import Foundation

struct Repo: Identifiable, Hashable {
    let project: String
    let name: String
    let host: Host
    let webURL: String
    let defaultBranch: String
    let lastActivity: Date?

    var id: String { project }
    var path: String { host == .github ? String(project.dropFirst("github.com/".count)) : project }
}

struct Branch: Identifiable, Hashable {
    let name: String
    let title: String
    let author: String
    let updated: Date?

    var id: String { name }
}

struct RequestDiff {
    struct File: Identifiable {
        let path: String
        let change: String
        let additions: Int
        let deletions: Int
        let patch: String?
        let patchIsTruncated: Bool
        var id: String { path }
    }

    let files: [File]
    let aheadCommits: Int
    let incomplete: Bool
    let webURL: String?
    /// "author: title" for each non-merge commit the target would gain.
    var commits: [String] = []
    var additions: Int { files.reduce(0) { $0 + $1.additions } }
    var deletions: Int { files.reduce(0) { $0 + $1.deletions } }

    static func limitedPatch(_ patch: String?) -> (String?, Bool) {
        guard let patch, !patch.isEmpty else { return (nil, false) }
        let limit = 12_000
        return patch.count > limit ? (String(patch.prefix(limit)), true) : (patch, false)
    }

    static func gitlab(_ data: Data) throws -> RequestDiff {
        guard let root = try json(data) as? [String: Any], let diffs = root["diffs"] as? [[String: Any]] else {
            throw Shell.Failure(message: "GitLab returned an invalid comparison")
        }
        let files = diffs.map { item -> File in
            let raw = item["diff"] as? String
            let (patch, truncated) = limitedPatch(raw)
            var additions = 0, deletions = 0
            for line in (raw ?? "").split(separator: "\n", omittingEmptySubsequences: true) {
                if line.hasPrefix("+") && !line.hasPrefix("+++") { additions += 1 }
                if line.hasPrefix("-") && !line.hasPrefix("---") { deletions += 1 }
            }
            let change = item["new_file"] as? Bool == true ? "added"
                : item["deleted_file"] as? Bool == true ? "deleted"
                : item["renamed_file"] as? Bool == true ? "renamed" : "modified"
            return File(path: item["new_path"] as? String ?? item["old_path"] as? String ?? "File",
                        change: change, additions: additions, deletions: deletions,
                        patch: patch, patchIsTruncated: truncated)
        }
        let incomplete = root["compare_timeout"] as? Bool == true || diffs.contains {
            $0["collapsed"] as? Bool == true || $0["too_large"] as? Bool == true
        }
        return RequestDiff(files: files, aheadCommits: (root["commits"] as? [Any])?.count ?? 0,
                           incomplete: incomplete, webURL: root["web_url"] as? String,
                           commits: (root["commits"] as? [[String: Any]] ?? []).filter { ($0["parent_ids"] as? [Any])?.count ?? 1 < 2 }
                               .map { "\($0["author_name"] as? String ?? "?"): \($0["title"] as? String ?? "")" })
    }

    static func github(_ data: Data) throws -> RequestDiff {
        guard let root = try json(data) as? [String: Any], let changed = root["files"] as? [[String: Any]] else {
            throw Shell.Failure(message: "GitHub returned an invalid comparison")
        }
        let files = changed.map { item -> File in
            let (patch, truncated) = limitedPatch(item["patch"] as? String)
            return File(path: item["filename"] as? String ?? "File",
                        change: item["status"] as? String ?? "modified",
                        additions: item["additions"] as? Int ?? 0,
                        deletions: item["deletions"] as? Int ?? 0,
                        patch: patch, patchIsTruncated: truncated)
        }
        return RequestDiff(files: files, aheadCommits: root["ahead_by"] as? Int ?? 0,
                           incomplete: changed.count >= 300, webURL: root["html_url"] as? String,
                           commits: (root["commits"] as? [[String: Any]] ?? []).filter { ($0["parents"] as? [Any])?.count ?? 1 < 2 }.map {
                               let c = $0["commit"] as? [String: Any]
                               let title = (c?["message"] as? String ?? "").components(separatedBy: "\n").first ?? ""
                               return "\((c?["author"] as? [String: Any])?["name"] as? String ?? "?"): \(title)"
                           })
    }
}

private let iso: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()

private func date(_ s: String?) -> Date? {
    guard let s else { return nil }
    return iso.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}

private let longLived: Set<String> = ["dev", "prd", "main", "master", "staging", "develop", "production"]
private let recent: TimeInterval = 21 * 86_400

private func json(_ data: Data) throws -> Any { try JSONSerialization.jsonObject(with: data) }

extension GitLab {
    static func compare(_ repo: Repo, source: String, target: String) async throws -> RequestDiff {
        let p = repo.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? repo.project
        let from = target.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? target
        let to = source.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? source
        let data = try await Shell.run("glab", ["api", "projects/\(p)/repository/compare?from=\(from)&to=\(to)"])
        return try RequestDiff.gitlab(data)
    }

    static func repos(groups: [String]) async throws -> [Repo] {
        let since = ISO8601DateFormatter().string(from: Date().addingTimeInterval(-90 * 86_400))
        var all: [Repo] = []
        for group in groups {
            let encodedGroup = group.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? group
            let data = try await Shell.run("glab", ["api", "groups/\(encodedGroup)/projects?include_subgroups=true&archived=false&simple=true&order_by=last_activity_at&per_page=100&last_activity_after=\(since)"])
            for p in (try json(data) as? [[String: Any]]) ?? [] {
                guard let path = p["path_with_namespace"] as? String else { continue }
                all.append(Repo(project: path, name: path.components(separatedBy: "/").last ?? path, host: .gitlab, webURL: p["web_url"] as? String ?? "",
                                defaultBranch: p["default_branch"] as? String ?? "main", lastActivity: date(p["last_activity_at"] as? String)))
            }
        }
        return all
    }

    static func branches(_ repo: Repo) async throws -> [Branch] {
        let p = repo.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? repo.project
        let data = try await Shell.run("glab", ["api", "projects/\(p)/repository/branches?sort=updated_desc&per_page=40"])
        return ((try json(data) as? [[String: Any]]) ?? []).compactMap { b in
            guard let name = b["name"] as? String, !longLived.contains(name), name != repo.defaultBranch,
                  b["merged"] as? Bool != true else { return nil }
            let commit = b["commit"] as? [String: Any]
            let updated = date(commit?["committed_date"] as? String)
            guard let updated, Date().timeIntervalSince(updated) < recent else { return nil }
            return Branch(name: name, title: commit?["title"] as? String ?? "", author: commit?["author_name"] as? String ?? "", updated: updated)
        }
    }

    static func open(_ repo: Repo, source: String, target: String, title: String) async throws -> String {
        let p = repo.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? repo.project
        let data = try await Shell.run("glab", ["api", "-X", "POST", "projects/\(p)/merge_requests",
                                                "-f", "source_branch=\(source)", "-f", "target_branch=\(target)",
                                                "-f", "title=\(title)"])
        guard let url = (try json(data) as? [String: Any])?["web_url"] as? String else { throw Shell.Failure(message: "GitLab didn't return the new MR") }
        return url
    }

    static func markReady(_ mr: OpenMR) async throws {
        let p = mr.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? mr.project
        let base = "projects/\(p)/merge_requests/\(mr.iid)"
        let data = try await Shell.run("glab", ["api", base])
        let title = (try json(data) as? [String: Any])?["title"] as? String ?? mr.title
        let ready = DraftTitle.ready(title)
        guard ready != title else {
            throw Shell.Failure(message: "!\(mr.iid) is a draft, but its title has no Draft: or WIP: prefix to remove")
        }
        _ = try await Shell.run("glab", ["api", "-X", "PUT", base, "-f", "title=\(ready)"])
    }
}

extension GitHub {
    static func compare(_ repo: Repo, source: String, target: String) async throws -> RequestDiff {
        let from = target.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? target
        let to = source.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? source
        let data = try await Shell.run("gh", ["api", "repos/\(repo.path)/compare/\(from)...\(to)?per_page=100"])
        return try RequestDiff.github(data)
    }

    static func repos(owners: [String]) async throws -> [Repo] {
        var seen = Set<String>()
        var all: [Repo] = []
        for owner in owners {
            let query = """
            query { repositoryOwner(login: "\(owner)") { repositories(first: 100, ownerAffiliations: OWNER, isArchived: false, orderBy: {field: PUSHED_AT, direction: DESC}) {
              nodes { nameWithOwner name url pushedAt defaultBranchRef { name } } } } }
            """
            let data = try await Shell.run("gh", ["api", "graphql", "-f", "query=\(query)"])
            let root = (try json(data) as? [String: Any])?["data"] as? [String: Any]
            let nodes = ((root?["repositoryOwner"] as? [String: Any])?["repositories"] as? [String: Any])?["nodes"] as? [[String: Any]] ?? []
            for r in nodes {
                guard let full = r["nameWithOwner"] as? String, seen.insert(full).inserted else { continue }
                let pushed = date(r["pushedAt"] as? String)
                guard let pushed, Date().timeIntervalSince(pushed) < 90 * 86_400 else { continue }
                all.append(Repo(project: "github.com/\(full)", name: r["name"] as? String ?? full, host: .github, webURL: r["url"] as? String ?? "",
                                defaultBranch: (r["defaultBranchRef"] as? [String: Any])?["name"] as? String ?? "main", lastActivity: pushed))
            }
        }
        return all
    }

    static func branches(_ repo: Repo) async throws -> [Branch] {
        let activity = try await Shell.run("gh", ["api", "repos/\(repo.path)/activity?activity_type=push&per_page=100"])
        var names: [String] = []
        for event in (try json(activity) as? [[String: Any]]) ?? [] {
            guard let ref = event["ref"] as? String, ref.hasPrefix("refs/heads/") else { continue }
            let name = String(ref.dropFirst("refs/heads/".count))
            guard let at = date(event["timestamp"] as? String), Date().timeIntervalSince(at) < recent else { break }
            if !longLived.contains(name), name != repo.defaultBranch, !names.contains(name) { names.append(name) }
        }
        guard !names.isEmpty else { return [] }
        let parts = repo.path.split(separator: "/")
        let refs = names.prefix(30).enumerated().map { i, name in
            "b\(i): ref(qualifiedName: \"refs/heads/\(name)\") { name associatedPullRequests(states: OPEN) { totalCount } target { ... on Commit { messageHeadline committedDate author { name } } } }"
        }.joined(separator: "\n")
        let owner = "repository(owner: \"\(parts[0])\", name: \"\(parts[1])\")"
        let data = try await Shell.run("gh", ["api", "graphql", "-f", "query=query { \(owner) { \(refs) } }"])
        let repoNode = ((try json(data) as? [String: Any])?["data"] as? [String: Any])?["repository"] as? [String: Any] ?? [:]
        let live = names.prefix(30).indices.filter { repoNode["b\($0)"] is [String: Any] }
        guard !live.isEmpty else { return [] }
        let compares = live.map { "c\($0): compare(headRef: \"\(names[$0])\") { aheadBy }" }.joined(separator: " ")
        let cmp = try await Shell.run("gh", ["api", "graphql", "-f", "query=query { \(owner) { base: ref(qualifiedName: \"refs/heads/dev\") { \(compares) } fallback: ref(qualifiedName: \"refs/heads/\(repo.defaultBranch)\") { \(compares) } } }"])
        let cmpNode = ((try json(cmp) as? [String: Any])?["data"] as? [String: Any])?["repository"] as? [String: Any] ?? [:]
        let base = (cmpNode["base"] as? [String: Any]) ?? (cmpNode["fallback"] as? [String: Any]) ?? [:]
        return names.prefix(30).indices.compactMap { i in
            guard let n = repoNode["b\(i)"] as? [String: Any], let name = n["name"] as? String,
                  ((base["c\(i)"] as? [String: Any])?["aheadBy"] as? Int ?? 1) > 0,
                  ((n["associatedPullRequests"] as? [String: Any])?["totalCount"] as? Int ?? 0) == 0 else { return nil }
            let target = n["target"] as? [String: Any]
            return Branch(name: name, title: target?["messageHeadline"] as? String ?? "",
                          author: (target?["author"] as? [String: Any])?["name"] as? String ?? "", updated: date(target?["committedDate"] as? String))
        }
    }

    static func open(_ repo: Repo, source: String, target: String, title: String) async throws -> String {
        let out = try await Shell.run("gh", ["pr", "create", "-R", repo.path, "--head", source, "--base", target,
                                              "--title", title, "--body", ""])
        let url = String(decoding: out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").last ?? ""
        guard url.hasPrefix("https://github.com/") else { throw Shell.Failure(message: "GitHub didn't return the new PR link") }
        return url
    }
}

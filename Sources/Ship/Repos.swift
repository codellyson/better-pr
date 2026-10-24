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

    static func open(_ repo: Repo, _ branch: Branch) async throws -> String {
        let p = repo.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? repo.project
        let hasDev = (try? await Shell.run("glab", ["api", "projects/\(p)/repository/branches/dev"])) != nil
        let data = try await Shell.run("glab", ["api", "-X", "POST", "projects/\(p)/merge_requests",
                                                "-f", "source_branch=\(branch.name)", "-f", "target_branch=\(hasDev ? "dev" : repo.defaultBranch)",
                                                "-f", "title=\(branch.title.isEmpty ? branch.name : branch.title)", "-F", "remove_source_branch=true"])
        guard let url = (try json(data) as? [String: Any])?["web_url"] as? String else { throw Shell.Failure(message: "GitLab didn't return the new MR") }
        return url
    }
}

extension GitHub {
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

    static func open(_ repo: Repo, _ branch: Branch) async throws -> String {
        let hasDev = (try? await Shell.run("gh", ["api", "repos/\(repo.path)/branches/dev"])) != nil
        let out = try await Shell.run("gh", ["pr", "create", "-R", repo.path, "--head", branch.name, "--base", hasDev ? "dev" : repo.defaultBranch,
                                              "--title", branch.title.isEmpty ? branch.name : branch.title, "--body", ""])
        return String(decoding: out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: "\n").last ?? ""
    }
}

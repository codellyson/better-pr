import Foundation

struct MRDetail: Equatable {
    struct File: Equatable, Identifiable {
        let path: String
        let additions: Int
        let deletions: Int
        let change: String
        var patch: String?
        var patchIsTruncated = false
        var id: String { path }
    }

    struct Commit: Equatable, Identifiable {
        let id: String
        let title: String
        let author: String
        let date: Date?
    }

    struct Check: Equatable, Identifiable {
        let name: String
        let stage: String
        let status: String
        let url: String?
        var jobID: Int? = nil
        var id: String { stage + "/" + name }
        var tone: Tone {
            switch status.lowercased() {
            case "success", "passed", "neutral", "skipped": return .good
            case "failed", "failure", "error", "canceled", "cancelled", "timed_out", "action_required": return .bad
            case "manual": return .muted
            default: return .busy
            }
        }
    }

    var description = ""
    var source = ""
    var target = ""
    var created: Date?
    var updated: Date?
    var additions = 0
    var deletions = 0
    var files: [File] = []
    var commits: [Commit] = []
    var checks: [Check] = []
    var approvedBy: [String] = []
    var review = ""
    var comments = 0
}

enum FilePatches {
    /// Parses `gh api --jq '{filename, patch}'` output: one compact JSON object per line.
    static func github(_ text: String) -> [String: String] {
        text.split(separator: "\n").reduce(into: [String: String]()) { found, line in
            guard let data = String(line).data(using: .utf8),
                  let f = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let path = f["filename"] as? String, let patch = f["patch"] as? String else { return }
            found[path] = patch
        }
    }
}

private let isoFrac: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()

private func parseDate(_ s: Any?) -> Date? {
    guard let s = s as? String else { return nil }
    return isoFrac.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}

private func object(_ data: Data) -> [String: Any] { (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:] }
private func array(_ data: Data) -> [[String: Any]] { (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] ?? [] }

extension GitLab {
    static func detail(_ mr: OpenMR) async throws -> MRDetail {
        let p = mr.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? mr.project
        let base = "projects/\(p)/merge_requests/\(mr.iid)"
        async let mrData = Shell.run("glab", ["api", base])
        async let commitData = Shell.run("glab", ["api", "\(base)/commits?per_page=50"])
        async let diffData = Shell.run("glab", ["api", "\(base)/diffs?per_page=100"])
        async let approvalData = Shell.run("glab", ["api", "\(base)/approvals"])

        let m = object(try await mrData)
        var d = MRDetail()
        d.description = m["description"] as? String ?? ""
        d.source = m["source_branch"] as? String ?? ""
        d.target = m["target_branch"] as? String ?? ""
        d.created = parseDate(m["created_at"])
        d.updated = parseDate(m["updated_at"])
        d.comments = m["user_notes_count"] as? Int ?? 0

        d.commits = array(try await commitData).map {
            .init(id: $0["id"] as? String ?? UUID().uuidString, title: $0["title"] as? String ?? "",
                  author: $0["author_name"] as? String ?? "", date: parseDate($0["created_at"]))
        }
        d.files = array(try await diffData).map { f in
            var add = 0, del = 0
            for line in (f["diff"] as? String ?? "").split(separator: "\n", omittingEmptySubsequences: true) {
                if line.hasPrefix("+") && !line.hasPrefix("+++") { add += 1 }
                if line.hasPrefix("-") && !line.hasPrefix("---") { del += 1 }
            }
            let change = f["new_file"] as? Bool == true ? "added" : f["deleted_file"] as? Bool == true ? "deleted" : f["renamed_file"] as? Bool == true ? "renamed" : "modified"
            let (patch, truncated) = RequestDiff.limitedPatch(f["diff"] as? String)
            return .init(path: f["new_path"] as? String ?? "", additions: add, deletions: del, change: change,
                         patch: patch, patchIsTruncated: truncated)
        }
        d.additions = d.files.reduce(0) { $0 + $1.additions }
        d.deletions = d.files.reduce(0) { $0 + $1.deletions }

        let approvals = object((try? await approvalData) ?? Data())
        d.approvedBy = (approvals["approved_by"] as? [[String: Any]] ?? []).compactMap { ($0["user"] as? [String: Any])?["username"] as? String }
        if let left = approvals["approvals_left"] as? Int, left > 0 { d.review = "Needs \(left) more approval\(left == 1 ? "" : "s")" }

        if let pipeline = (m["head_pipeline"] as? [String: Any])?["id"] as? Int {
            let jobs = array((try? await Shell.run("glab", ["api", "projects/\(p)/pipelines/\(pipeline)/jobs?per_page=100"])) ?? Data())
            d.checks = jobs.map { .init(name: $0["name"] as? String ?? "", stage: $0["stage"] as? String ?? "", status: $0["status"] as? String ?? "", url: $0["web_url"] as? String, jobID: $0["id"] as? Int) }
                .sorted { $0.stage == $1.stage ? $0.name < $1.name : $0.stage < $1.stage }
        }
        return d
    }
}

extension GitHub {
    static func detail(_ mr: OpenMR) async throws -> MRDetail {
        let repo = String(mr.project.dropFirst("github.com/".count))
        let data = try await Shell.run("gh", ["pr", "view", String(mr.iid), "-R", repo, "--json",
                                              "body,headRefName,baseRefName,createdAt,updatedAt,additions,deletions,files,commits,statusCheckRollup,reviews,reviewDecision,comments"])
        let patchText = (try? await Shell.run("gh", ["api", "--paginate", "repos/\(repo)/pulls/\(mr.iid)/files?per_page=100",
                                                     "--jq", ".[] | select(.patch != null) | {filename, patch}"]))
            .map { String(decoding: $0, as: UTF8.self) } ?? ""
        let patches = FilePatches.github(patchText)
        let m = object(data)
        var d = MRDetail()
        d.description = m["body"] as? String ?? ""
        d.source = m["headRefName"] as? String ?? ""
        d.target = m["baseRefName"] as? String ?? ""
        d.created = parseDate(m["createdAt"])
        d.updated = parseDate(m["updatedAt"])
        d.additions = m["additions"] as? Int ?? 0
        d.deletions = m["deletions"] as? Int ?? 0
        d.comments = (m["comments"] as? [Any])?.count ?? 0
        d.files = (m["files"] as? [[String: Any]] ?? []).map {
            let path = $0["path"] as? String ?? ""
            let (patch, truncated) = RequestDiff.limitedPatch(patches[path])
            return .init(path: path, additions: $0["additions"] as? Int ?? 0,
                         deletions: $0["deletions"] as? Int ?? 0, change: ($0["changeType"] as? String ?? "modified").lowercased(),
                         patch: patch, patchIsTruncated: truncated)
        }
        d.commits = (m["commits"] as? [[String: Any]] ?? []).map { c in
            let author = (c["authors"] as? [[String: Any]])?.first?["name"] as? String ?? ""
            return .init(id: c["oid"] as? String ?? UUID().uuidString, title: c["messageHeadline"] as? String ?? "", author: author, date: parseDate(c["committedDate"]))
        }
        d.checks = (m["statusCheckRollup"] as? [[String: Any]] ?? []).map { c in
            let status = (c["conclusion"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? c["state"] as? String ?? c["status"] as? String ?? ""
            return .init(name: c["name"] as? String ?? c["context"] as? String ?? "check", stage: c["workflowName"] as? String ?? "",
                         status: status, url: c["detailsUrl"] as? String ?? c["targetUrl"] as? String)
        }
        let reviews = m["reviews"] as? [[String: Any]] ?? []
        d.approvedBy = reviews.filter { $0["state"] as? String == "APPROVED" }.compactMap { ($0["author"] as? [String: Any])?["login"] as? String }
        switch m["reviewDecision"] as? String ?? "" {
        case "CHANGES_REQUESTED": d.review = "Changes requested"
        case "REVIEW_REQUIRED": d.review = "Review required"
        default: break
        }
        return d
    }
}

import AppKit
import Foundation
import SwiftUI

enum Station: Int, CaseIterable, Comparable {
    case mr, dev, devCI, prd, prdCI, live

    var label: String { ["MR", "dev", "dev CI", "prd", "prd CI", "live"][rawValue] }

    static func < (a: Station, b: Station) -> Bool { a.rawValue < b.rawValue }
}

enum Outcome: Equatable {
    case running, live, onDev, stopped(String), interrupted

    var label: String {
        switch self {
        case .running: return "Running"
        case .live: return "Live on prd"
        case .onDev: return "On dev"
        case .stopped: return "Stopped"
        case .interrupted: return "Interrupted"
        }
    }
}

struct Run: Identifiable, Equatable {
    let id: String
    let log: URL
    var project = ""
    var iid = ""
    var title = "Starting…"
    var started: Date
    var ended: Date?
    var done: [Station: Date] = [:]
    var outcome: Outcome = .running
    var riders: [String] = []
    var lines: [String] = []
    var pid: Int32?
    /// Commit each branch's pipeline was awaited at, and the dev → prod request a promotion merges.
    var shas: [String: String] = [:]
    var promoIID: String?

    var prodBranch = "prd"

    var isGitHub: Bool { project.hasPrefix("github.com/") }
    var repo: String { project.split(separator: "/").last.map(String.init) ?? "" }
    var mark: String { isGitHub ? "#" : "!" }
    var webURL: URL? {
        isGitHub ? URL(string: "https://\(project)/pull/\(iid)") : URL(string: "https://gitlab.com/\(project)/-/merge_requests/\(iid)")
    }
    var isRunning: Bool { outcome == .running }

    enum Route { case unknown, devOnly, direct, full }
    var route: Route = .unknown

    var stations: [Station] {
        switch route {
        case .devOnly: return [.mr, .dev, .devCI]
        case .direct: return [.mr, .prd, .prdCI]
        default: return Station.allCases
        }
    }

    var current: Station {
        stations.first { done[$0] == nil } ?? stations.last!
    }

    var finishedOK: Bool { outcome == .live || outcome == .onDev }

    var resultLabel: String {
        switch outcome {
        case .live: return route == .direct ? "Merged into \(prodBranch)" : "Live on \(prodBranch)"
        case .onDev: return "Merged into dev"
        default: return outcome.label
        }
    }

    var statusLabel: String {
        if finishedOK { return "Done · \(resultLabel)" }
        if isRunning {
            switch current {
            case .mr, .dev: return "Merging…"
            case .devCI: return "Merged into dev · checking CI"
            case .prd: return "Promoting to \(prodBranch)…"
            case .prdCI: return "Merged into \(prodBranch) · checking CI"
            case .live: return "Finishing…"
            }
        }
        if outcome == .interrupted {
            if done[.prd] != nil { return "Merged into \(prodBranch) · CI not confirmed" }
            if done[.dev] != nil { return "Merged into dev · CI not confirmed" }
        }
        return stopReason ?? outcome.label
    }

    func label(_ station: Station) -> String {
        switch station {
        case .prd: return prodBranch
        case .prdCI: return "\(prodBranch) CI"
        default: return station.label
        }
    }

    var stopReason: String? {
        if case .stopped(let reason) = outcome { return reason }
        return nil
    }

    var duration: TimeInterval { (ended ?? Date()).timeIntervalSince(started) }

    func split(_ station: Station) -> TimeInterval? {
        guard let end = done[station] else { return nil }
        let previous = stations.filter { $0 < station }.compactMap { done[$0] }.max() ?? started
        return end.timeIntervalSince(previous)
    }
}

enum SHIPHome {
    static let dir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".ship")
}

enum RunLog {
    static let dir = SHIPHome.dir.appendingPathComponent("logs")
    @MainActor private static var cache: [URL: (modified: Date, size: Int, run: Run)] = [:]

    private static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyyMMdd-HHmmss"
        return f
    }()

    @MainActor static func loadAll(in directory: URL = dir) -> [Run] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory,
                            includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey])) ?? []
        var next: [URL: (modified: Date, size: Int, run: Run)] = [:]
        var runs: [Run] = []
        for file in files where file.pathExtension == "log" {
            let values = try? file.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            guard let modified = values?.contentModificationDate, let size = values?.fileSize else {
                if let run = parse(file) { runs.append(run) }
                continue
            }
            let run: Run?
            if let old = cache[file], old.modified == modified, old.size == size, !old.run.isRunning {
                run = old.run
            } else {
                run = parse(file)
            }
            if let run {
                next[file] = (modified, size, run)
                runs.append(run)
            }
        }
        cache = next
        return runs.sorted { $0.started > $1.started }
    }

    static func parse(_ url: URL) -> Run? {
        guard let start = stamp.date(from: String(url.deletingPathExtension().lastPathComponent.prefix(15))),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        var run = Run(id: url.path, log: url, started: start)
        run.lines = text.split(separator: "\n").map(String.init)
        var inRiders = false
        var last = start

        for line in run.lines {
            if inRiders, line.hasPrefix("  ") {
                run.riders.append(line.trimmingCharacters(in: .whitespaces))
                continue
            }
            inRiders = false
            guard line.hasPrefix("["), line.count > 11 else { continue }
            let t = time(String(line.dropFirst().prefix(8)), on: start)
            last = t
            let msg = String(line.dropFirst(11))

            if let m = msg.firstMatch(of: #/^starting (\S+) [!#](\d+)$/#) {
                run.project = String(m.1)
                run.iid = String(m.2)
            } else if let m = msg.firstMatch(of: #/shipping (\S+) [!#](\d+): (.*)/#) {
                run.project = String(m.1)
                run.iid = String(m.2)
                run.title = String(m.3)
            } else if let m = msg.firstMatch(of: #/^merged into (\S+)$/#) {
                if m.1 == "dev" {
                    run.done[.mr] = t
                    run.done[.dev] = t
                } else {
                    for station in [Station.mr, .dev, .devCI] where run.done[station] == nil { run.done[station] = t }
                    run.done[.prd] = t
                    run.prodBranch = String(m.1)
                }
            } else if let m = msg.firstMatch(of: #/^(\S+) pipeline: success$/#) {
                run.done[m.1 == "dev" ? .devCI : .prdCI] = t
            } else if let m = msg.firstMatch(of: #/^waiting for (\S+) pipeline at ([0-9a-f]+)$/#) {
                run.shas[String(m.1)] = String(m.2)
            } else if let m = msg.firstMatch(of: #/^dev -> (\S+) is [!#]?(\d*)/#) {
                run.prodBranch = String(m.1)
                if !m.2.isEmpty { run.promoIID = String(m.2) }
            } else if msg.hasPrefix("LIVE:") {
                run.done[.live] = t
                run.outcome = .live
                run.ended = t
            } else if msg.hasPrefix("FAILED: ") {
                run.outcome = .stopped(String(msg.dropFirst(8)))
                run.ended = t
            } else if msg == "route: dev" {
                run.route = .devOnly
            } else if let m = msg.firstMatch(of: #/^route: dev -> (\S+)$/#) {
                run.route = .full
                run.prodBranch = String(m.1)
            } else if let m = msg.firstMatch(of: #/^route: (\S+)$/#) {
                run.route = .direct
                run.prodBranch = String(m.1)
            } else if msg == "promoting dev" {
                for station in [Station.mr, .dev, .devCI] { run.done[station] = t }
            } else if msg == "on dev" {
                run.outcome = .onDev
                run.ended = t
            } else if msg.hasPrefix("no prd branch") || msg.hasPrefix("no prod branch") {
                run.outcome = .onDev
                run.ended = t
            } else if msg.hasPrefix("also going to ") {
                inRiders = true
            }
        }

        if let pidText = try? String(contentsOf: url.appendingPathExtension("pid"), encoding: .utf8),
           let pid = Int32(pidText.trimmingCharacters(in: .whitespacesAndNewlines)) {
            run.pid = pid
        }
        if run.outcome == .running, !(run.pid.map { kill($0, 0) == 0 } ?? false) {
            if run.project.isEmpty, let first = run.lines.first(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }) {
                run.title = "Couldn't start"
                run.outcome = .stopped(first.trimmingCharacters(in: .whitespaces))
            } else {
                run.outcome = run.done[.devCI] != nil && run.done[.prd] == nil ? .onDev : .interrupted
            }
            run.ended = last
        }
        if run.route == .unknown {
            if run.outcome == .onDev { run.route = .devOnly }
            else if run.done[.prd] != nil && run.done[.devCI] == run.done[.prd] { run.route = .direct }
        }
        return run
    }

    private static func time(_ hms: String, on day: Date) -> Date {
        let parts = hms.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 3 else { return day }
        var t = Calendar.current.date(bySettingHour: parts[0], minute: parts[1], second: parts[2], of: day) ?? day
        if t < day.addingTimeInterval(-60) { t = t.addingTimeInterval(86_400) }
        return t
    }
}

struct OpenMR: Identifiable, Hashable {
    let id: String
    let iid: Int
    let title: String
    let web_url: String
    let author: String
    let project: String
    let target: String
    let source: String
    let isGitHub: Bool
    let statusText: String
    let tone: Tone
    var created: Date? = nil
    var updated: Date? = nil

    var repo: String { project.split(separator: "/").last.map(String.init) ?? project }
    var mark: String { isGitHub ? "#" : "!" }
    var status: (text: String, tone: Tone) { (statusText, tone) }
    var isDraft: Bool { statusText == "Draft" }
    var canShip: Bool { statusText != "Conflict" && !isDraft }

    var isStale: Bool { (created.map { Date().timeIntervalSince($0) } ?? 0) > 14 * 86_400 }

    var age: String {
        guard let created else { return "—" }
        let days = Int(Date().timeIntervalSince(created) / 86_400)
        if days >= 365 { return "\(days / 365)y" }
        if days >= 60 { return "\(days / 30)mo" }
        if days >= 1 { return "\(days)d" }
        let hours = Int(Date().timeIntervalSince(created) / 3600)
        return hours >= 1 ? "\(hours)h" : "new"
    }

    var ageHelp: String {
        let f = { (d: Date?) in d?.formatted(date: .abbreviated, time: .shortened) ?? "unknown" }
        return "Opened \(f(created)) · last updated \(f(updated))"
    }

    static func date(_ s: String?) -> Date? {
        guard let s else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
    }
}

enum DraftTitle {
    /// GitLab tracks drafts with a title prefix. Removes "Draft:", "WIP:", "[Draft]" and "(WIP)".
    static func ready(_ title: String) -> String {
        title.replacingOccurrences(of: #"^\s*(?:[\[(]\s*)?(?:draft|wip)\b\s*(?:[\])]\s*)?:?\s*"#,
                                   with: "", options: [.regularExpression, .caseInsensitive])
    }
}

enum Tone: Hashable { case good, busy, bad, muted }

enum Lines {
    private static let palette: [NSColor] = [
        NSColor(srgbRed: 0.00, green: 0.34, blue: 0.72, alpha: 1),
        NSColor(srgbRed: 0.18, green: 0.62, blue: 0.36, alpha: 1),
        NSColor(srgbRed: 0.91, green: 0.47, blue: 0.18, alpha: 1),
        NSColor(srgbRed: 0.56, green: 0.27, blue: 0.68, alpha: 1),
        NSColor(srgbRed: 0.76, green: 0.09, blue: 0.36, alpha: 1),
        NSColor(srgbRed: 0.79, green: 0.60, blue: 0.02, alpha: 1),
        NSColor(srgbRed: 0.05, green: 0.55, blue: 0.55, alpha: 1),
        NSColor(srgbRed: 0.25, green: 0.32, blue: 0.71, alpha: 1),
        NSColor(srgbRed: 0.47, green: 0.33, blue: 0.28, alpha: 1),
        NSColor(srgbRed: 0.42, green: 0.55, blue: 0.14, alpha: 1),
    ]

    static func color(_ repo: String) -> Color {
        let hash = repo.unicodeScalars.reduce(UInt(0)) { $0 &* 31 &+ UInt($1.value) }
        let base = palette[Int(hash % UInt(palette.count))]
        let lifted = base.blended(withFraction: 0.35, of: .white) ?? base
        return Color(nsColor: NSColor(name: nil) { appearance in
            appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? lifted : base
        })
    }
}

enum Host: String, CaseIterable, Identifiable {
    case gitlab, github

    var id: String { rawValue }
    var name: String { self == .gitlab ? "GitLab" : "GitHub" }
    var tool: String { self == .gitlab ? "glab" : "gh" }
    var loginCommand: String { self == .gitlab ? "glab auth login --hostname gitlab.com" : "gh auth login --hostname github.com --web --git-protocol https" }
}

enum Account: Equatable {
    case checking, signedIn(String), signedOut, missingTool, offline
}

enum GitLab {
    static let defaultGroups: [String] = []

    private struct MR: Decodable {
        let id: Int
        let iid: Int
        let title: String
        let web_url: String
        let draft: Bool
        let has_conflicts: Bool
        let detailed_merge_status: String?
        let target_branch: String
        let source_branch: String
        let created_at: String?
        let updated_at: String?
        let author: Author
        let references: Refs
        struct Author: Decodable { let username: String }
        struct Refs: Decodable { let full: String }
    }

    static func user() async throws -> String {
        let data = try await Shell.run("glab", ["api", "user"])
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["username"] as? String ?? "?"
    }

    static func openMRs(groups: [String], fetch: (String, [String]) async throws -> Data = Shell.run) async throws -> [OpenMR] {
        var all: [OpenMR] = []
        var seen = Set<String>()
        for group in groups {
            let encodedGroup = group.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? group
            var page = 1
            while true {
                let data = try await fetch("glab", ["api", "groups/\(encodedGroup)/merge_requests?state=opened&per_page=100&page=\(page)"])
                let requests = try JSONDecoder().decode([MR].self, from: data)
                for mr in requests where seen.insert("gl\(mr.id)").inserted {
                    let (text, tone) = status(mr)
                    all.append(OpenMR(id: "gl\(mr.id)", iid: mr.iid, title: mr.title, web_url: mr.web_url, author: mr.author.username,
                                      project: String(mr.references.full.split(separator: "!").first ?? ""), target: mr.target_branch, source: mr.source_branch,
                                      isGitHub: false, statusText: text, tone: tone,
                                      created: OpenMR.date(mr.created_at), updated: OpenMR.date(mr.updated_at)))
                }
                guard requests.count == 100 else { break }
                page += 1
            }
        }
        return all
    }

    private static func status(_ mr: MR) -> (String, Tone) {
        if mr.has_conflicts { return ("Conflict", .bad) }
        if mr.draft { return ("Draft", .muted) }
        switch mr.detailed_merge_status ?? "" {
        case "mergeable": return ("Ready", .good)
        case "ci_still_running", "ci_must_pass": return ("Pipeline running", .busy)
        case "checking", "unchecked", "preparing", "approvals_syncing": return ("Checking", .busy)
        case "discussions_not_resolved": return ("Open threads", .bad)
        case "not_approved": return ("Needs approval", .busy)
        case "need_rebase": return ("Needs rebase", .bad)
        case "conflict": return ("Conflict", .bad)
        case let other: return (other.replacingOccurrences(of: "_", with: " ").capitalized, .muted)
        }
    }
}

enum GitHub {
    static let defaultOwners: [String] = []

    private struct Response: Decodable {
        let data: DataField
        struct DataField: Decodable { let search: Search }
        struct Search: Decodable {
            let nodes: [PR]
            let pageInfo: PageInfo
        }
        struct PageInfo: Decodable {
            let hasNextPage: Bool
            let endCursor: String?
        }
    }

    private struct PR: Decodable {
        let number: Int
        let title: String
        let url: String
        let isDraft: Bool
        let baseRefName: String
        let headRefName: String
        let mergeStateStatus: String
        let createdAt: String?
        let updatedAt: String?
        let author: Login?
        let repository: Repo
        let commits: Commits
        struct Login: Decodable { let login: String }
        struct Repo: Decodable { let nameWithOwner: String }
        struct Commits: Decodable { let nodes: [Node] }
        struct Node: Decodable { let commit: Commit }
        struct Commit: Decodable { let statusCheckRollup: Rollup? }
        struct Rollup: Decodable { let state: String }
    }

    static func user() async throws -> String {
        String(decoding: try await Shell.run("gh", ["api", "user", "-q", ".login"]), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func openPRs(owners: [String], fetch: (String, [String]) async throws -> Data = Shell.run) async throws -> [OpenMR] {
        guard !owners.isEmpty else { return [] }
        var all: [OpenMR] = []
        var seen = Set<String>()
        for owner in owners {
            // shortcut: GitHub search caps each owner's results at 1,000; use repository connections if that becomes a real limit.
            var cursor: String?
            repeat {
                let after = cursor.map { ", after: \"\($0)\"" } ?? ""
                let query = """
                query { search(query: "is:pr is:open user:\(owner)", type: ISSUE, first: 100\(after)) {
                  pageInfo { hasNextPage endCursor }
                  nodes { ... on PullRequest {
                    number title url isDraft baseRefName headRefName mergeStateStatus createdAt updatedAt author { login } repository { nameWithOwner }
                    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }
                """
                let data = try await fetch("gh", ["api", "graphql", "-f", "query=\(query)"])
                let search = try JSONDecoder().decode(Response.self, from: data).data.search
                for pr in search.nodes {
                    let id = "gh\(pr.repository.nameWithOwner)#\(pr.number)"
                    guard seen.insert(id).inserted else { continue }
                    let (text, tone) = status(pr)
                    all.append(OpenMR(id: id, iid: pr.number, title: pr.title, web_url: pr.url,
                                      author: pr.author?.login ?? "?", project: "github.com/\(pr.repository.nameWithOwner)", target: pr.baseRefName, source: pr.headRefName,
                                      isGitHub: true, statusText: text, tone: tone,
                                      created: OpenMR.date(pr.createdAt), updated: OpenMR.date(pr.updatedAt)))
                }
                guard search.pageInfo.hasNextPage else { break }
                guard let next = search.pageInfo.endCursor, next != cursor else { throw Shell.Failure(message: "GitHub returned an incomplete pull request page") }
                cursor = next
            } while true
        }
        return all
    }

    private static func status(_ pr: PR) -> (String, Tone) {
        if pr.isDraft { return ("Draft", .muted) }
        let checks = pr.commits.nodes.first?.commit.statusCheckRollup?.state ?? ""
        if checks == "FAILURE" || checks == "ERROR" { return ("Checks failed", .bad) }
        switch pr.mergeStateStatus {
        case "DIRTY": return ("Conflict", .bad)
        case "BEHIND": return ("Needs update", .bad)
        case "BLOCKED": return checks == "PENDING" || checks == "EXPECTED" ? ("Pipeline running", .busy) : ("Needs approval", .busy)
        case "CLEAN", "HAS_HOOKS", "UNSTABLE": return checks == "PENDING" || checks == "EXPECTED" ? ("Pipeline running", .busy) : ("Ready", .good)
        default: return ("Checking", .busy)
        }
    }
}

enum Shell {
    static let path = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    private actor Gate {
        private var running = 0
        private var waiting: [CheckedContinuation<Void, Never>] = []

        func enter() async {
            if running < 4 { running += 1; return }
            await withCheckedContinuation { waiting.append($0) }
        }

        func leave() {
            if waiting.isEmpty { running -= 1 } else { waiting.removeFirst().resume() }
        }
    }

    private static let gate = Gate()

    static func isTransient(_ message: String) -> Bool {
        let text = message.lowercased()
        return ["timeout", "timed out", "tls", "connection reset", "connection refused", "no such host", "dial tcp",
                "eof", "network", "offline", "502", "503", "504", "temporarily"].contains(where: text.contains)
    }

    static func run(_ tool: String, _ args: [String]) async throws -> Data {
        await gate.enter()
        defer { Task { await gate.leave() } }
        var attempt = 0
        while true {
            attempt += 1
            do {
                return try await once(tool, args)
            } catch let failure as Failure where attempt < 3 && isTransient(failure.message) {
                try? await Task.sleep(for: .seconds(Double(attempt) * 1.5))
            }
        }
    }

    private static func once(_ tool: String, _ args: [String]) async throws -> Data {
        try await Task.detached {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
            p.arguments = [tool] + args
            var env = ProcessInfo.processInfo.environment
            env["PATH"] = path
            p.environment = env
            let out = Pipe(), err = Pipe()
            p.standardOutput = out
            p.standardError = err
            try p.run()
            let errReader = Task.detached { err.fileHandleForReading.readDataToEndOfFile() }
            let data = out.fileHandleForReading.readDataToEndOfFile()
            let errData = await errReader.value
            p.waitUntilExit()
            guard p.terminationStatus == 0 else {
                throw Failure(message: String(decoding: errData, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
            }
            return data
        }.value
    }
}

@MainActor
final class Store: ObservableObject {
    @Published var runs: [Run] = []
    @Published var mrs: [OpenMR] = []
    @Published var mrError: String?
    @Published var notice: String? {
        didSet {
            guard let shown = notice else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 6) { if self.notice == shown { self.notice = nil } }
        }
    }
    @Published var loadingMRs = false
    @Published var accounts: [Host: Account] = [.gitlab: .checking, .github: .checking]
    @Published var repos: [Repo] = []
    @Published var branches: [String: [Branch]] = [:]
    @Published var lastRefreshed: Date?
    @Published var details: [String: MRDetail] = [:]
    @Published var prodBranches: [String: [String]] = [:]
    @Published var destChoice: [String: String] = [:]
    @Published var startingShips: [String: Date] = [:]
    @Published var detailErrors: [String: String] = [:]
    @Published var activity: [PeerEvent] = []
    @Published var activityLoaded: Date?
    @Published var loadingActivity = false
    @Published var activityError: String?
    @Published var gitlabGroups: [String] { didSet { UserDefaults.standard.set(gitlabGroups, forKey: "gitlabGroups") } }
    @Published var githubOwners: [String] { didSet { UserDefaults.standard.set(githubOwners, forKey: "githubOwners") } }
    var openMain: (() -> Void)?
    static let shared = Store()

    private var timers: [Timer] = []
    private let launchedAt = Date()

    static let engine: URL = Bundle.main.url(forResource: "ship", withExtension: nil)
        ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("bin/ship")

    private init() {
        gitlabGroups = UserDefaults.standard.stringArray(forKey: "gitlabGroups") ?? GitLab.defaultGroups
        githubOwners = UserDefaults.standard.stringArray(forKey: "githubOwners") ?? GitHub.defaultOwners
        reloadRuns()
        Task { await refreshAll() }
        timers.append(Timer(timeInterval: 2, repeats: true) { _ in Task { @MainActor in self.reloadRuns() } })
        timers.append(Timer(timeInterval: 30, repeats: true) { _ in Task { @MainActor in await self.reloadMRs() } })
        timers.append(Timer(timeInterval: 300, repeats: true) { _ in Task { @MainActor in await self.reloadRepos() } })
        timers.forEach { RunLoop.main.add($0, forMode: .common) }
    }

    var stoppedRuns: [Run] { runs.filter { $0.stopReason != nil } }

    @Published var cleared: Set<String> = Set(UserDefaults.standard.stringArray(forKey: "clearedRuns") ?? [])

    var liveRuns: [Run] {
        runs.filter { $0.isRunning || (!cleared.contains($0.id) && ($0.ended.map { Date().timeIntervalSince($0) < 600 } ?? false)) }
    }

    func clearFinished() {
        cleared.formUnion(runs.filter { !$0.isRunning }.map(\.id))
        UserDefaults.standard.set(Array(cleared.suffix(500)), forKey: "clearedRuns")
    }

    var activeCount: Int { runs.filter(\.isRunning).count }

    func recentSuccessfulRun(for mr: OpenMR) -> Run? {
        runs.first { run in
            guard run.finishedOK, run.project == mr.project, run.iid == String(mr.iid),
                  let ended = run.ended, Date().timeIntervalSince(ended) < 600 else { return false }
            return mr.updated.map { $0 <= ended } ?? true
        }
    }

    var watchedGitHubOwners: [String] {
        guard let mine = me(.github), !githubOwners.contains(mine) else { return githubOwners }
        return [mine] + githubOwners
    }

    func me(_ host: Host) -> String? {
        if case .signedIn(let user) = accounts[host] { return user }
        return nil
    }

    func refreshAll() async {
        reloadRuns()
        await reloadMRs()
        await reloadRepos()
        branches = [:]
        if activityLoaded != nil { await reloadActivity() }
    }

    func reloadRepos() async {
        var found: [Repo] = []
        var failed = Set<Host>()
        var errors: [String] = []
        for host in Host.allCases where me(host) != nil {
            do {
                found += try await host == .gitlab
                    ? GitLab.repos(groups: gitlabGroups)
                    : GitHub.repos(owners: watchedGitHubOwners)
            } catch {
                failed.insert(host)
                errors.append("Couldn't refresh \(host.name) repositories: \(error.localizedDescription)")
            }
        }
        repos = found + repos.filter { failed.contains($0.host) || offlineHosts.contains($0.host) }
        if !errors.isEmpty { notice = errors.joined(separator: "  ") }
    }

    func loadBranches(_ repo: Repo) async {
        do {
            let open = Set(mrs.filter { $0.project == repo.project }.map(\.source))
            let list = try await repo.host == .gitlab ? GitLab.branches(repo) : GitHub.branches(repo)
            branches[repo.project] = list.filter { !open.contains($0.name) }
        } catch {
            notice = "Couldn't load branches for \(repo.name): \(error.localizedDescription)"
        }
    }

    func preferredRequestTarget(for repo: Repo) async -> String {
        do {
            if repo.host == .gitlab {
                let p = repo.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? repo.project
                _ = try await Shell.run("glab", ["api", "projects/\(p)/repository/branches/dev"])
            } else {
                _ = try await Shell.run("gh", ["api", "repos/\(repo.path)/branches/dev"])
            }
            return "dev"
        } catch {
            return repo.defaultBranch
        }
    }

    func previewRequest(_ repo: Repo, source: String, target: String) async throws -> RequestDiff {
        try await repo.host == .gitlab
            ? GitLab.compare(repo, source: source, target: target)
            : GitHub.compare(repo, source: source, target: target)
    }

    func createRequest(_ repo: Repo, source: String, target: String, title: String) async throws -> String {
        if mrs.contains(where: { $0.project == repo.project && $0.source == source && $0.target == target }) {
            throw Shell.Failure(message: "A request from \(source) to \(target) is already open. Refresh the list to view it.")
        }
        let url = try await repo.host == .gitlab
            ? GitLab.open(repo, source: source, target: target, title: title)
            : GitHub.open(repo, source: source, target: target, title: title)
        branches[repo.project]?.removeAll { $0.name == source }
        Task { await reloadMRs() }
        return url
    }

    func loadDetail(_ mr: OpenMR) async {
        detailErrors[mr.id] = nil
        details[mr.id] = nil
        for attempt in 1...3 {
            do {
                let detail = try await mr.isGitHub ? GitHub.detail(mr) : GitLab.detail(mr)
                guard !Task.isCancelled else { return }
                details[mr.id] = detail
                return
            } catch {
                guard !Task.isCancelled else { return }
                if attempt == 3 { detailErrors[mr.id] = error.localizedDescription }
                else { try? await Task.sleep(for: .seconds(2)) }
            }
        }
    }

    func closeRequest(_ mr: OpenMR) async {
        do {
            if mr.isGitHub {
                _ = try await Shell.run("gh", ["pr", "close", String(mr.iid), "-R", String(mr.project.dropFirst("github.com/".count))])
            } else {
                let p = mr.project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? mr.project
                _ = try await Shell.run("glab", ["api", "-X", "PUT", "projects/\(p)/merge_requests/\(mr.iid)", "-f", "state_event=close"])
            }
            notice = "Closed \(mr.mark)\(mr.iid)"
            mrs.removeAll { $0.id == mr.id }
        } catch {
            notice = "Couldn't close \(mr.mark)\(mr.iid): \(error.localizedDescription)"
        }
    }

    func markReady(_ mr: OpenMR) async {
        do {
            if mr.isGitHub {
                _ = try await Shell.run("gh", ["pr", "ready", String(mr.iid), "-R", String(mr.project.dropFirst("github.com/".count))])
            } else {
                try await GitLab.markReady(mr)
            }
            notice = "Marked \(mr.mark)\(mr.iid) ready"
            await reloadMRs()
        } catch {
            notice = "Couldn't mark \(mr.mark)\(mr.iid) ready: \(error.localizedDescription)"
        }
    }

    func signOut(_ host: Host) {
        runInTerminal(host.tool, host == .gitlab ? "glab auth logout --hostname gitlab.com" : "gh auth logout --hostname github.com")
    }

    func reloadRuns() {
        let fresh = RunLog.loadAll()
        let notifications = RunNotifications.newlyFinished(before: runs, after: fresh, launchedAt: launchedAt)
        if fresh != runs { runs = fresh }
        for run in notifications { RunNotifications.deliver(run) }
        let pending = startingShips.filter { url, started in
            !fresh.contains { $0.webURL?.absoluteString == url && $0.started >= started.addingTimeInterval(-2) }
        }
        if pending != startingShips { startingShips = pending }
    }

    func reloadMRs() async {
        loadingMRs = true
        defer { loadingMRs = false; lastRefreshed = Date() }
        await checkAccounts()
        var found: [OpenMR] = []
        var errors: [String] = []
        for host in Host.allCases where me(host) != nil {
            do {
                found += try await host == .gitlab ? GitLab.openMRs(groups: gitlabGroups) : GitHub.openPRs(owners: watchedGitHubOwners)
            } catch {
                errors.append("Couldn't load \(host.name): \(error.localizedDescription)")
                found += mrs.filter { ($0.isGitHub ? Host.github : .gitlab) == host }
            }
        }
        let kept = mrs.filter { mr in offlineHosts.contains(mr.isGitHub ? .github : .gitlab) }
        mrs = (found + kept).sorted { $0.repo == $1.repo ? $0.iid > $1.iid : $0.repo < $1.repo }
        mrError = errors.isEmpty ? nil : errors.joined(separator: "  ")
    }

    func checkAccounts() async {
        for host in Host.allCases {
            do {
                let name = try await host == .gitlab ? GitLab.user() : GitHub.user()
                accounts[host] = .signedIn(name)
            } catch {
                let text = error.localizedDescription.lowercased()
                if text.contains("no such file") {
                    accounts[host] = .missingTool
                } else if ["connect", "no such host", "timeout", "timed out", "dial tcp", "network", "offline", "eof", "tls", "502", "503", "504"].contains(where: text.contains) {
                    accounts[host] = .offline
                } else {
                    accounts[host] = .signedOut
                }
            }
        }
    }

    var offlineHosts: [Host] { Host.allCases.filter { accounts[$0] == .offline } }
    var signedOutHosts: [Host] { Host.allCases.filter { accounts[$0] == .signedOut || accounts[$0] == .missingTool } }

    var anySignedIn: Bool {
        accounts.values.contains { if case .signedIn = $0 { return true } else { return false } }
    }

    func signIn(_ host: Host) {
        runInTerminal(host.tool, host.loginCommand)
    }

    private func runInTerminal(_ tool: String, _ command: String) {
        let script = SHIPHome.dir.appendingPathComponent("\(tool)-account.command")
        let body = """
        #!/bin/bash
        export PATH="\(Shell.path)"
        if ! command -v \(tool) >/dev/null; then
          echo "Installing \(tool) with Homebrew…"
          brew install \(tool) || exit 1
        fi
        \(command)
        echo
        echo "Done. Switch back to Weaver; it picks this up within 30 seconds."
        """
        do {
            try FileManager.default.createDirectory(at: SHIPHome.dir, withIntermediateDirectories: true)
            try body.write(to: script, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: script.path)
            NSWorkspace.shared.open(script)
        } catch {
            notice = "Couldn't open Terminal: \(error.localizedDescription)"
        }
    }

    func eta(for run: Run) -> TimeInterval? {
        guard run.isRunning else { return nil }
        let live = runs.filter { $0.outcome == .live }
        let sameRepo = live.first { $0.project == run.project }?.duration
        let all = live.map(\.duration).sorted()
        guard let typical = sameRepo ?? (all.isEmpty ? nil : all[all.count / 2]) else { return nil }
        return max(0, typical - run.duration)
    }

    func ship(_ url: String, to dest: String? = nil) {
        let started = Date()
        startingShips[url] = started
        if !run(["--bg", url] + (dest.map { [$0] } ?? []), notice: nil) {
            startingShips[url] = nil
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
            if self.startingShips[url] == started { self.startingShips[url] = nil }
        }
    }

    func promote(_ project: String, to dest: String) {
        _ = run(["--bg", "promote", project, dest], notice: "Promoting dev to \(dest)…")
    }

    func destinations(for project: String) async -> [String] {
        if let cached = prodBranches[project] { return cached }
        if let saved = (UserDefaults.standard.dictionary(forKey: "prodBranches") as? [String: [String]])?[project] {
            prodBranches[project] = saved
            return saved
        }
        var found: [String] = []
        for b in ["prd", "main", "master"] {
            do {
                if project.hasPrefix("github.com/") {
                    _ = try await Shell.run("gh", ["api", "repos/\(project.dropFirst(11))/branches/\(b)"])
                } else {
                    let p = project.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? project
                    _ = try await Shell.run("glab", ["api", "projects/\(p)/repository/branches/\(b)"])
                }
                found.append(b)
            } catch {
                if Shell.isTransient(error.localizedDescription) { return [] }
            }
        }
        prodBranches[project] = found
        var saved = UserDefaults.standard.dictionary(forKey: "prodBranches") as? [String: [String]] ?? [:]
        saved[project] = found
        UserDefaults.standard.set(saved, forKey: "prodBranches")
        return found
    }

    private func run(_ args: [String], notice text: String?) -> Bool {
        let p = Process()
        p.executableURL = Store.engine
        p.arguments = args
        do {
            try p.run()
            p.waitUntilExit()
            guard p.terminationStatus == 0 else {
                notice = "Couldn't start ship (exit \(p.terminationStatus))."
                return false
            }
            if let text { notice = text }
        } catch {
            notice = "Couldn't start ship: \(error.localizedDescription)"
            return false
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.reloadRuns() }
        return true
    }

    func shipFromClipboard() {
        let text = NSPasteboard.general.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard Store.isRequestLink(text) else {
            notice = "The clipboard doesn't hold a GitLab MR or GitHub PR link. Copy one and try again."
            return
        }
        ship(text)
    }

    static func isRequestLink(_ text: String) -> Bool {
        (text.contains("gitlab.com/") && text.contains("/-/merge_requests/")) || (text.contains("github.com/") && text.contains("/pull/"))
    }

    func stop(_ run: Run) {
        guard let pid = run.pid else { return }
        kill(pid, SIGTERM)
        reloadRuns()
    }
}

extension TimeInterval {
    var clock: String {
        let s = Int(self.rounded())
        return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s % 3600 / 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
    }
}

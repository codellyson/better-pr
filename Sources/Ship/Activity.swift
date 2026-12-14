import AppKit
import SwiftUI

struct PeerEvent: Identifiable, Hashable {
    enum Kind: String { case opened, merged, closed }

    let kind: Kind
    let at: Date
    let actor: String?
    let author: String
    let title: String
    let url: String
    let project: String
    let target: String
    let iid: Int
    let isGitHub: Bool

    var id: String { "\(url)#\(kind.rawValue)" }
    var repo: String { project.split(separator: "/").last.map(String.init) ?? project }
    var mark: String { isGitHub ? "#" : "!" }

    static let window: TimeInterval = 7 * 86_400

    /// One request becomes up to three events: when it was opened, merged or closed inside the window.
    static func events(title: String, url: String, project: String, target: String, iid: Int, isGitHub: Bool, author: String,
                       created: Date?, merged: Date?, mergedBy: String?, closed: Date?, closedBy: String?, since: Date) -> [PeerEvent] {
        func make(_ kind: Kind, _ at: Date?, _ actor: String?) -> PeerEvent? {
            guard let at, at >= since else { return nil }
            return PeerEvent(kind: kind, at: at, actor: actor, author: author, title: title, url: url, project: project,
                             target: target, iid: iid, isGitHub: isGitHub)
        }
        return [make(.opened, created, author),
                make(.merged, merged, mergedBy ?? author),
                merged == nil ? make(.closed, closed, closedBy) : nil].compactMap { $0 }
    }

    static func days(_ events: [PeerEvent], calendar: Calendar = .current) -> [(day: Date, events: [PeerEvent])] {
        Dictionary(grouping: events) { calendar.startOfDay(for: $0.at) }
            .map { ($0.key, $0.value.sorted { $0.at > $1.at }) }
            .sorted { $0.day > $1.day }
    }
}

extension GitLab {
    private struct ActivityMR: Decodable {
        let iid: Int
        let title: String
        let web_url: String
        let target_branch: String
        let created_at: String?
        let merged_at: String?
        let closed_at: String?
        let author: User
        let merge_user: User?
        let merged_by: User?
        let closed_by: User?
        let references: Refs
        struct User: Decodable { let username: String }
        struct Refs: Decodable { let full: String }
    }

    static func activity(groups: [String], since: Date, fetch: (String, [String]) async throws -> Data = Shell.run) async throws -> [PeerEvent] {
        let after = ISO8601DateFormatter().string(from: since)
        var all: [PeerEvent] = []
        var seen = Set<String>()
        for group in groups {
            let encodedGroup = group.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? group
            // shortcut: stops at 500 requests per group a week; page further if a group is that busy.
            for page in 1...5 {
                let data = try await fetch("glab", ["api", "groups/\(encodedGroup)/merge_requests?state=all&updated_after=\(after)&order_by=updated_at&per_page=100&page=\(page)"])
                let requests = try JSONDecoder().decode([ActivityMR].self, from: data)
                for mr in requests where seen.insert(mr.web_url).inserted {
                    all += PeerEvent.events(title: mr.title, url: mr.web_url, project: String(mr.references.full.split(separator: "!").first ?? ""),
                                            target: mr.target_branch, iid: mr.iid, isGitHub: false, author: mr.author.username,
                                            created: OpenMR.date(mr.created_at), merged: OpenMR.date(mr.merged_at),
                                            mergedBy: (mr.merge_user ?? mr.merged_by)?.username,
                                            closed: OpenMR.date(mr.closed_at), closedBy: mr.closed_by?.username, since: since)
                }
                if requests.count < 100 { break }
            }
        }
        return all
    }
}

extension GitHub {
    private struct ActivityResponse: Decodable {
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
        struct PR: Decodable {
            let number: Int
            let title: String
            let url: String
            let baseRefName: String
            let createdAt: String?
            let mergedAt: String?
            let closedAt: String?
            let author: Login?
            let mergedBy: Login?
            let repository: Repo
            struct Login: Decodable { let login: String }
            struct Repo: Decodable { let nameWithOwner: String }
        }
    }

    static func activity(owners: [String], since: Date, fetch: (String, [String]) async throws -> Data = Shell.run) async throws -> [PeerEvent] {
        let day = since.formatted(.iso8601.year().month().day())
        var all: [PeerEvent] = []
        var seen = Set<String>()
        for owner in owners {
            var cursor: String?
            for _ in 1...5 {
                let after = cursor.map { ", after: \"\($0)\"" } ?? ""
                let query = """
                query { search(query: "is:pr user:\(owner) updated:>=\(day)", type: ISSUE, first: 100\(after)) {
                  pageInfo { hasNextPage endCursor }
                  nodes { ... on PullRequest {
                    number title url baseRefName createdAt mergedAt closedAt author { login } mergedBy { login } repository { nameWithOwner } } } } }
                """
                let search = try JSONDecoder().decode(ActivityResponse.self, from: try await fetch("gh", ["api", "graphql", "-f", "query=\(query)"])).data.search
                for pr in search.nodes where seen.insert(pr.url).inserted {
                    // GitHub's search doesn't say who closed a PR, so a close has no actor.
                    all += PeerEvent.events(title: pr.title, url: pr.url, project: "github.com/\(pr.repository.nameWithOwner)",
                                            target: pr.baseRefName, iid: pr.number, isGitHub: true, author: pr.author?.login ?? "?",
                                            created: OpenMR.date(pr.createdAt), merged: OpenMR.date(pr.mergedAt), mergedBy: pr.mergedBy?.login,
                                            closed: OpenMR.date(pr.closedAt), closedBy: nil, since: since)
                }
                guard search.pageInfo.hasNextPage, let next = search.pageInfo.endCursor else { break }
                cursor = next
            }
        }
        return all
    }
}

extension Store {
    func reloadActivity() async {
        loadingActivity = true
        defer { loadingActivity = false; activityLoaded = Date() }
        let since = Calendar.current.startOfDay(for: Date().addingTimeInterval(-PeerEvent.window + 86_400))
        var found: [PeerEvent] = []
        var errors: [String] = []
        for host in Host.allCases where me(host) != nil {
            do {
                found += try await host == .gitlab
                    ? GitLab.activity(groups: gitlabGroups, since: since)
                    : GitHub.activity(owners: watchedGitHubOwners, since: since)
            } catch {
                errors.append("Couldn't load \(host.name) activity: \(error.localizedDescription)")
                found += activity.filter { $0.isGitHub == (host == .github) }
            }
        }
        activity = found.sorted { $0.at > $1.at }
        activityError = errors.isEmpty ? nil : errors.joined(separator: "  ")
    }
}

struct ActivityView: View {
    @ObservedObject private var store = Store.shared
    @Binding var selectedMR: OpenMR.ID?
    @AppStorage("activityTeammatesOnly") private var teammatesOnly = false

    private var events: [PeerEvent] {
        store.activity.filter { !teammatesOnly || $0.actor != store.me($0.isGitHub ? .github : .gitlab) }
    }

    var body: some View {
        let days = PeerEvent.days(events)
        List {
            Section {
                HStack {
                    Picker("Show", selection: $teammatesOnly) {
                        Text("Everyone").tag(false)
                        Text("Teammates").tag(true)
                    }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                    if store.loadingActivity { ProgressView().controlSize(.small) }
                    Spacer()
                    Text("Last 7 days").foregroundStyle(.secondary)
                }
                if let error = store.activityError { Text(error).foregroundStyle(.red) }
                if days.isEmpty && !store.loadingActivity && store.activityLoaded != nil {
                    Text("No merge requests opened, merged or closed in the last 7 days.").foregroundStyle(.secondary)
                }
            }
            ForEach(days, id: \.day) { day in
                Section {
                    ForEach(day.events) { event in ActivityRow(event: event, selectedMR: $selectedMR) }
                } header: {
                    HStack(alignment: .firstTextBaseline) {
                        Text(dayTitle(day.day)).font(.headline).foregroundStyle(.primary)
                        Spacer()
                        Text(summary(day.events)).foregroundStyle(.secondary).monospacedDigit()
                    }
                    .textCase(nil)
                    .padding(.vertical, 4)
                }
            }
        }
        .listStyle(.inset(alternatesRowBackgrounds: false))
        .task {
            if store.activityLoaded.map({ Date().timeIntervalSince($0) > 120 }) ?? true { await store.reloadActivity() }
        }
    }

    private func dayTitle(_ day: Date) -> String {
        let calendar = Calendar.current
        if calendar.isDateInToday(day) { return "Today" }
        if calendar.isDateInYesterday(day) { return "Yesterday" }
        return day.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }

    private func summary(_ events: [PeerEvent]) -> String {
        [PeerEvent.Kind.merged, .opened, .closed].compactMap { kind in
            let n = events.filter { $0.kind == kind }.count
            return n == 0 ? nil : "\(n) \(kind.rawValue)"
        }.joined(separator: " · ")
    }
}

struct ActivityRow: View {
    @ObservedObject private var store = Store.shared
    let event: PeerEvent
    @Binding var selectedMR: OpenMR.ID?

    private var openRequest: OpenMR? { store.mrs.first { $0.web_url == event.url } }

    var body: some View {
        Button {
            if let openRequest { selectedMR = openRequest.id } else { open(event.url) }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Text(event.at.formatted(date: .omitted, time: .shortened))
                    .monospacedDigit().foregroundStyle(.secondary)
                    .frame(width: 64, alignment: .leading)
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: "\(event.mark)\(event.iid) \(event.title)").lineLimit(1)
                    HStack(spacing: 6) {
                        Circle().fill(Lines.color(event.repo)).frame(width: 8, height: 8)
                        Text(event.repo)
                        Text("·")
                        Text(verb).foregroundStyle(color)
                    }
                    .font(.callout).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 3)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(openRequest == nil ? "Open in \(event.isGitHub ? "GitHub" : "GitLab")" : "Show details")
        .contextMenu {
            Button(event.isGitHub ? "Open in GitHub" : "Open in GitLab") { open(event.url) }
            Button("Copy Link") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(event.url, forType: .string)
            }
        }
    }

    private var verb: String {
        switch event.kind {
        case .opened: return "\(event.author) opened it into \(event.target)"
        case .merged: return "\(event.actor ?? event.author) merged it into \(event.target)"
        case .closed: return event.actor.map { "\($0) closed it" } ?? "Closed without merging"
        }
    }

    private var color: Color {
        switch event.kind {
        case .merged: return .green
        case .opened: return .primary
        case .closed: return .secondary
        }
    }
}

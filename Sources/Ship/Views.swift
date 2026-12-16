import AppKit
import ServiceManagement
import SwiftUI

enum Place: Hashable {
    case all, activity, repo(String), history, stopped, accounts
}

private struct RequestDraft: Identifiable {
    let id = UUID()
    let repo: Repo?
    let branch: Branch?
    var target: String?
}

struct MainView: View {
    @ObservedObject private var store = Store.shared
    @State private var place: Place? = .all
    @State private var selected: Run.ID?
    @State private var selectedMR: OpenMR.ID?
    @State private var showShipSheet = false
    @State private var requestDraft: RequestDraft?
    @State private var search = ""
    @State private var columns: NavigationSplitViewVisibility = .detailOnly
    @State private var groupExpansion: [String: Bool] = [:]

    private var needsOnboarding: Bool { !store.anySignedIn && !store.accounts.values.contains(.checking) && store.offlineHosts.isEmpty }

    var body: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List(selection: $place) {
                Section {
                    Label("All lines", systemImage: "point.3.connected.trianglepath.dotted").tag(Place.all)
                    Label("Team activity", systemImage: "person.2").tag(Place.activity)
                    CountRow(title: "Shipped", icon: "clock.arrow.circlepath", count: store.runs.filter { $0.outcome == .live || $0.outcome == .onDev }.count).tag(Place.history)
                    CountRow(title: "Stopped", icon: "exclamationmark.octagon", count: store.stoppedRuns.count).tag(Place.stopped)
                }
                ForEach(store.repoGroups) { group in
                    Section(isExpanded: expanded(group)) {
                        ForEach(group.repos) { repo in
                            RepoRow(repo: repo,
                                    live: store.runs.filter { $0.project == repo.project && $0.isRunning }.count,
                                    open: store.mrs.filter { $0.project == repo.project }.count)
                                .tag(Place.repo(repo.project))
                        }
                    } header: {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(group.owner)
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(.primary)
                                .lineLimit(2)
                            Spacer(minLength: 4)
                            Text(group.host.name)
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            Text("\(group.repos.count)")
                                .font(.caption2)
                                .monospacedDigit()
                                .foregroundStyle(.secondary)
                        }
                        .textCase(nil)
                        .padding(.top, 12)
                    }
                }
            }
            .listStyle(.sidebar)
            .safeAreaInset(edge: .bottom) {
                Button { place = .accounts } label: { AccountsPanel().padding(10).contentShape(Rectangle()) }
                    .buttonStyle(.plain)
                    .background(.bar)
                    .overlay(alignment: .top) { Divider() }
                    .help("Accounts and what Ship watches")
            }
            .navigationSplitViewColumnWidth(min: 240, ideal: 280, max: 320)
        } detail: {
            Group {
                if needsOnboarding || place == .accounts {
                    AccountsView(onboarding: needsOnboarding)
                } else if place == .activity {
                    ActivityView(selectedMR: $selectedMR)
                } else if place == .history {
                    HistoryView(selected: $selected, stoppedOnly: false)
                } else if place == .stopped {
                    HistoryView(selected: $selected, stoppedOnly: true)
                } else if case .repo(let project) = place, let repo = store.repos.first(where: { $0.project == project }) {
                    RepoView(repo: repo, search: search, selected: $selected, selectedMR: $selectedMR,
                             onNewRequest: { branch in requestDraft = RequestDraft(repo: repo, branch: branch) },
                             onProductionRequest: { prod in
                                 requestDraft = RequestDraft(repo: repo, branch: Branch(name: "dev", title: "Dev → \(prod)", author: "", updated: nil), target: prod)
                             })
                } else {
                    LinesView(search: $search, selected: $selected, selectedMR: $selectedMR,
                              onNewRequest: { requestDraft = RequestDraft(repo: nil, branch: nil) })
                }
            }
            .toolbar {
                ToolbarItem(placement: .navigation) {
                    Button { place = place == .accounts ? .all : .accounts } label: {
                        Label("Accounts", systemImage: store.signedOutHosts.isEmpty && store.offlineHosts.isEmpty ? "person.crop.circle" : "person.crop.circle.badge.exclamationmark")
                    }
                    .help("Accounts: sign in, reconnect, switch account")
                }
                ToolbarItem(placement: .primaryAction) {
                    Button { Task { await store.refreshAll() } } label: {
                        Label(store.loadingMRs ? "Refreshing…" : "Refresh", systemImage: "arrow.clockwise")
                    }
                    .labelStyle(.titleAndIcon)
                    .keyboardShortcut("r", modifiers: .command)
                    .disabled(store.loadingMRs)
                    .help(refreshHelp)
                }
            }
        }
        .inspector(isPresented: inspectorPresented) {
            Group {
                if let mr = store.mrs.first(where: { $0.id == selectedMR }) {
                    MRInspector(mr: mr)
                } else if let run = store.runs.first(where: { $0.id == selected }) {
                    RunInspector(run: run)
                }
            }
            .inspectorColumnWidth(min: 320, ideal: 380, max: 520)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { closeInspector() } label: {
                        Label("Close details", systemImage: "xmark.circle.fill")
                    }
                    .labelStyle(.iconOnly)
                    .keyboardShortcut(.cancelAction)
                    .help("Close details (Esc)")
                }
            }
        }
        .onChange(of: selected) { _, new in
            if new != nil { selectedMR = nil }
        }
        .onChange(of: place) { _, new in
            if case .repo(let project) = new,
               let group = store.repoGroups.first(where: { $0.repos.contains(where: { $0.project == project }) }) {
                groupExpansion[group.id] = true
            }
        }
        .onChange(of: selectedMR) { _, new in
            if new != nil { selected = nil }
        }
        .onChange(of: store.mrs.map(\.id)) { _, ids in
            if let id = selectedMR, !ids.isEmpty, !ids.contains(id) { selectedMR = nil }
        }
        .navigationTitle(title)
        .background {
            Group {
                Button("") { store.shipFromClipboard() }.keyboardShortcut("v", modifiers: [.command, .shift])
                Button("") { showShipSheet = true }.keyboardShortcut("n")
            }
            .hidden()
        }
        .overlay(alignment: .bottom) {
            if let notice = store.notice {
                Text(notice)
                    .font(.callout)
                    .lineLimit(2)
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10))
                    .shadow(color: .black.opacity(0.25), radius: 8, y: 3)
                    .padding(.bottom, 20)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .onTapGesture { store.notice = nil }
            }
        }
        .animation(.easeOut(duration: 0.2), value: store.notice)
        .sheet(isPresented: $showShipSheet) { ShipSheet() }
        .sheet(item: $requestDraft) { draft in
            CreateRequestSheet(initialRepo: draft.repo, initialBranch: draft.branch, initialTarget: draft.target)
        }
        .onAppear {
            // `open Ship.app --args -startPlace accounts|repo:<project>` lands on that page.
            switch UserDefaults.standard.string(forKey: "startPlace") {
            case "accounts": place = .accounts
            case "activity": place = .activity
            case let p? where p.hasPrefix("repo:"): place = .repo(String(p.dropFirst(5)))
            default: break
            }
            if let mr = UserDefaults.standard.string(forKey: "startMR") { selectedMR = mr }
        }
    }

    private var refreshHelp: String {
        guard let at = store.lastRefreshed else { return "Refresh (⌘R)" }
        return "Refresh (⌘R) · last refreshed \(at.formatted(date: .omitted, time: .standard))"
    }

    private func expanded(_ group: RepoGroup) -> Binding<Bool> {
        Binding(get: { groupExpansion[group.id] ?? (group.repos.count <= 12 || store.repoGroups.count == 1) },
                set: { groupExpansion[group.id] = $0 })
    }

    private var inspectorPresented: Binding<Bool> {
        Binding(get: { selected != nil || selectedMR != nil },
                set: { if !$0 { closeInspector() } })
    }

    private func closeInspector() {
        selected = nil
        selectedMR = nil
    }

    private var title: String {
        switch place {
        case .repo(let p): return store.repos.first { $0.project == p }?.name ?? "Repo"
        case .activity: return "Team activity"
        case .history: return "Shipped"
        case .stopped: return "Stopped"
        case .accounts: return "Accounts"
        default: return "Weaver"
        }
    }
}

struct CountRow: View {
    let title: String
    let icon: String
    let count: Int

    var body: some View {
        HStack {
            Label(title, systemImage: icon)
            Spacer()
            if count > 0 { Text("\(count)").monospacedDigit().foregroundStyle(.secondary) }
        }
    }
}

struct RepoRow: View {
    let repo: Repo
    let live: Int
    let open: Int

    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(Lines.color(repo.name)).frame(width: 9, height: 9)
            Text(repo.name).lineLimit(1).truncationMode(.middle)
            Spacer()
            if live > 0 {
                Image(systemName: "paperplane.fill").font(.caption).foregroundStyle(Lines.color(repo.name))
            }
            if open > 0 { Text("\(open)").font(.caption).monospacedDigit().foregroundStyle(.secondary) }
        }
        .font(.callout)
        .padding(.vertical, 3)
        .help("\(repo.path) · \(open) open · default branch \(repo.defaultBranch)")
    }
}

struct LiveRunsSection: View {
    @ObservedObject private var store = Store.shared
    let runs: [Run]
    @Binding var selected: Run.ID?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionHeader(title: "Live runs", detail: runs.isEmpty ? nil : "\(runs.filter(\.isRunning).count) moving")
            if runs.isEmpty {
                Text("No ships running. Pick a ready merge request below and choose Ship, or copy a link and press Ship from Clipboard.")
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 20)
                    .padding(.bottom, 18)
            } else {
                ScrollView {
                    VStack(spacing: 2) {
                        ForEach(runs) { run in
                            Button { selected = selected == run.id ? nil : run.id } label: {
                                RunRow(run: run, eta: store.eta(for: run), isSelected: selected == run.id)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.bottom, 12)
                }
                .frame(maxHeight: min(CGFloat(runs.count) * 74 + 12, 380))
            }
        }
    }
}

struct MRFilterBar: View {
    @Binding var mineOnly: Bool

    var body: some View {
        Picker("Show", selection: $mineOnly) {
            Text("Everyone").tag(false)
            Text("Mine").tag(true)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .fixedSize()
    }
}

extension Store {
    func filtered(_ list: [OpenMR], search: String, mineOnly: Bool) -> [OpenMR] {
        list.filter { mr in
            (!mineOnly || mr.author == me(mr.isGitHub ? .github : .gitlab)) &&
            (search.isEmpty || "\(mr.title) \(mr.repo) \(mr.author) \(mr.source) \(mr.iid)".localizedCaseInsensitiveContains(search))
        }
    }
}

struct LinesView: View {
    @ObservedObject private var store = Store.shared
    @Binding var search: String
    @FocusState private var searching: Bool
    @Binding var selected: Run.ID?
    @Binding var selectedMR: OpenMR.ID?
    let onNewRequest: () -> Void
    @AppStorage("showTeam") private var showTeam = false

    private var all: [OpenMR] { store.filtered(store.mrs, search: search, mineOnly: false) }
    private var mine: [OpenMR] { all.filter { $0.author == store.me($0.isGitHub ? .github : .gitlab) } }
    private var team: [OpenMR] { all.filter { $0.author != store.me($0.isGitHub ? .github : .gitlab) } }
    private var running: [Run] { store.liveRuns }

    var body: some View {
        GeometryReader { geometry in
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                let toolbarLayout = geometry.size.width < 850
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
                    : AnyLayout(HStackLayout(spacing: 10))
                toolbarLayout {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                        TextField("Filter by title, repo, author or branch", text: $search)
                            .textFieldStyle(.plain)
                            .focused($searching)
                        if !search.isEmpty {
                            Button { search = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                                .buttonStyle(.plain)
                                .help("Clear filter")
                        }
                    }
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 8))
                    .background(Button("") { searching = true }.keyboardShortcut("f").hidden())
                    .frame(maxWidth: .infinity)
                    HStack(spacing: 10) {
                        Button { store.shipFromClipboard() } label: { Label("Ship from Clipboard", systemImage: "doc.on.clipboard") }
                            .help("Ship the MR or PR link on your clipboard (⇧⌘V)")
                        Button("New MR or PR…", action: onNewRequest)
                            .help("Create a merge request or pull request from a branch")
                    }
                }
                .controlSize(.large)
                ConnectionBanner()
                if !running.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Activity").font(.title3.weight(.semibold))
                            Spacer()
                            if running.contains(where: { !$0.isRunning }) {
                                Button("Clear Finished") { store.clearFinished() }
                                    .buttonStyle(.borderless)
                                    .help("Finished and stopped ships also leave on their own after 10 minutes. History keeps them.")
                            }
                        }
                        ForEach(running) { run in
                            Button { selected = selected == run.id ? nil : run.id } label: {
                                RunRow(run: run, eta: store.eta(for: run), isSelected: selected == run.id,
                                       compact: geometry.size.width < 700).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("Your merge requests").font(.title3.weight(.semibold))
                        if store.loadingMRs { ProgressView().controlSize(.small) }
                    }
                    if let error = store.mrError { Text(error).foregroundStyle(.red) }
                    if mine.isEmpty && !store.loadingMRs {
                        Text(!store.offlineHosts.isEmpty ? "Waiting for the connection to load your merge requests."
                             : search.isEmpty ? "You have no open merge requests." : "None of yours match \u{201C}\(search)\u{201D}.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(mine) { mr in MergeCard(mr: mr, selected: $selectedMR, compact: geometry.size.width < 700) }
                }
                if !team.isEmpty {
                    DisclosureGroup(isExpanded: $showTeam) {
                        VStack(spacing: 10) {
                            ForEach(team) { mr in MergeCard(mr: mr, selected: $selectedMR, compact: geometry.size.width < 700) }
                        }
                        .padding(.top, 10)
                    } label: {
                        Text("Team's merge requests · \(team.count)").font(.title3.weight(.semibold))
                    }
                }
            }
            .padding(24)
            .frame(width: min(900, geometry.size.width), alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        }
    }
}

struct MergeCard: View {
    @ObservedObject private var store = Store.shared
    let mr: OpenMR
    @Binding var selected: OpenMR.ID?
    var compact = false
    @State private var confirmProd = false
    @State private var confirmClose = false

    private var prod: String? { store.prodBranches[mr.project]?.first }
    private var isSelected: Bool { selected == mr.id }
    private var isShipping: Bool {
        store.startingShips[mr.web_url] != nil || store.recentSuccessfulRun(for: mr) != nil || store.runs.contains {
            $0.isRunning && $0.project == mr.project && $0.iid == String(mr.iid)
        }
    }

    var body: some View {
        Group {
            if compact {
                VStack(alignment: .leading, spacing: 10) {
                    detailsButton
                    HStack { MergeButtons(mr: mr, confirmProd: $confirmProd) }
                    closeButton
                }
            } else {
                HStack(alignment: .center, spacing: 16) {
                    detailsButton
                    closeButton
                    MergeButtons(mr: mr, confirmProd: $confirmProd)
                }
            }
        }
        .padding(14)
        .background(isSelected ? Color.accentColor.opacity(0.14) : Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
        .confirmationDialog("Merge \(mr.mark)\(mr.iid) into dev, then dev into \(prod ?? "prd")?", isPresented: $confirmProd) {
            Button("Merge, then \(prod ?? "prd")") { store.ship(mr.web_url, to: prod) }
        } message: {
            Text("Everything already on dev goes to \(prod ?? "prd") too, including teammates' merges.")
        }
        .confirmationDialog("Close \(mr.mark)\(mr.iid) without merging?", isPresented: $confirmClose) {
            Button("Close \(mr.isGitHub ? "Pull Request" : "Merge Request")", role: .destructive) { Task { await store.closeRequest(mr) } }
        } message: {
            Text("\(mr.title)\n\nNothing is deleted. You can reopen it in \(mr.isGitHub ? "GitHub" : "GitLab").")
        }
        .task(id: mr.project) { if mr.target == "dev" { _ = await store.destinations(for: mr.project) } }
    }

    private var detailsButton: some View {
        Button { selected = isSelected ? nil : mr.id } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(mr.title).font(.body.weight(.semibold)).lineLimit(2)
                HStack(spacing: 6) {
                    Circle().fill(Lines.color(mr.repo)).frame(width: 8, height: 8)
                    Text(verbatim: "\(mr.repo) \(mr.mark)\(mr.iid)")
                    Text("·")
                    AgeText(mr: mr)
                    Text("·")
                    StatusText(text: mr.status.text, tone: mr.status.tone)
                }
                .font(.callout)
                .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(isSelected ? "Close" : "View") details for \(mr.mark)\(mr.iid): \(mr.title)")
        .help(mr.canShip ? "View details" : "Can't merge: \(mr.status.text.lowercased()). View details.")
    }

    private var closeButton: some View {
        Button("Close…") { confirmClose = true }
            .buttonStyle(.borderless)
            .foregroundStyle(.secondary)
            .disabled(isShipping)
            .help("Close this merge request without merging it")
    }
}

struct MRTable: View {
    @ObservedObject private var store = Store.shared
    let mrs: [OpenMR]
    @Binding var selection: OpenMR.ID?

    var body: some View {
        Table(mrs, selection: $selection) {
            TableColumn("Merge request") { mr in
                HStack(spacing: 6) {
                    Text(verbatim: "\(mr.mark)\(mr.iid)").monospacedDigit().foregroundStyle(.secondary)
                    Text(mr.title).lineLimit(1)
                }
            }
            .width(min: 260, ideal: 420)
            TableColumn("Line") { mr in
                HStack(spacing: 6) {
                    Circle().fill(Lines.color(mr.repo)).frame(width: 8, height: 8)
                    Text(mr.repo).lineLimit(1)
                }
            }
            .width(min: 140, ideal: 190)
            TableColumn("Age") { mr in AgeText(mr: mr) }
                .width(min: 40, ideal: 50)
            TableColumn("Into") { mr in Text(mr.target).lineLimit(1).foregroundStyle(.secondary) }
                .width(min: 50, ideal: 70)
            TableColumn("Author") { mr in Text(mr.author).lineLimit(1) }
                .width(min: 80, ideal: 120)
            TableColumn("Status") { mr in StatusText(text: mr.status.text, tone: mr.status.tone) }
                .width(min: 100, ideal: 130)
            TableColumn("") { mr in ShipMenu(mr: mr) }
                .width(min: 170, ideal: 190)
        }
        .contextMenu(forSelectionType: OpenMR.ID.self) { ids in
            if let mr = mrs.first(where: { ids.contains($0.id) }) {
                if mr.isDraft {
                    Button("Mark Ready") { Task { await store.markReady(mr) } }
                } else {
                    Button("Merge into \(mr.target)") { store.ship(mr.web_url) }.disabled(!mr.canShip)
                }
                Divider()
                Button(mr.isGitHub ? "Open in GitHub" : "Open in GitLab") { open(mr.web_url) }
                Button("Copy Link") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(mr.web_url, forType: .string)
                }
            }
        }
    }
}

struct RepoView: View {
    @ObservedObject private var store = Store.shared
    let repo: Repo
    let search: String
    @Binding var selected: Run.ID?
    @Binding var selectedMR: OpenMR.ID?
    let onNewRequest: (Branch?) -> Void
    let onProductionRequest: (String) -> Void
    @State private var loadingBranches = false

    private var runs: [Run] { store.liveRuns.filter { $0.project == repo.project } }
    private var mrs: [OpenMR] { store.filtered(store.mrs.filter { $0.project == repo.project }, search: search, mineOnly: false) }
    private var branches: [Branch] { store.branches[repo.project] ?? [] }

    var body: some View {
        GeometryReader { geometry in
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                let headerLayout = geometry.size.width < 700
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
                    : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 10))
                headerLayout {
                    HStack(spacing: 10) {
                        Circle().fill(Lines.color(repo.name)).frame(width: 12, height: 12)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(repo.name).font(.title2.weight(.semibold))
                            Text("\(repo.path) · default branch \(repo.defaultBranch)").font(.callout).foregroundStyle(.secondary)
                        }
                    }
                    HStack {
                        Spacer(minLength: 0)
                        Button(repo.host == .github ? "New PR…" : "New MR…") { onNewRequest(nil) }
                            .buttonStyle(.borderedProminent)
                        PromoteButton(repo: repo, onOpenRequest: onProductionRequest)
                        Button(repo.host == .github ? "Open in GitHub" : "Open in GitLab") { open(repo.webURL) }
                    }
                }

                if !runs.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Activity").font(.title3.weight(.semibold))
                        ForEach(runs) { run in
                            Button { selected = selected == run.id ? nil : run.id } label: {
                                RunRow(run: run, eta: store.eta(for: run), isSelected: selected == run.id,
                                       compact: geometry.size.width < 700).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text("Merge requests").font(.title3.weight(.semibold))
                    if mrs.isEmpty {
                        Text("None open.").foregroundStyle(.secondary)
                    }
                    ForEach(mrs) { mr in MergeCard(mr: mr, selected: $selectedMR, compact: geometry.size.width < 700) }
                }

                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("Branches without a merge request").font(.title3.weight(.semibold))
                        if loadingBranches { ProgressView().controlSize(.small) }
                    }
                    Text("Pushed in the last 3 weeks and not merged yet.").font(.callout).foregroundStyle(.secondary)
                    if branches.isEmpty && !loadingBranches {
                        Text("Nothing waiting. Every recent branch has a merge request.").foregroundStyle(.secondary)
                    }
                    ForEach(branches) { b in BranchCard(repo: repo, branch: b, onNewRequest: { onNewRequest(b) }) }
                }
            }
            .padding(24)
            .frame(width: min(900, geometry.size.width), alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        }
        .task(id: repo.project) {
            guard store.branches[repo.project] == nil else { return }
            loadingBranches = true
            await store.loadBranches(repo)
            loadingBranches = false
        }
    }
}

struct BranchCard: View {
    let repo: Repo
    let branch: Branch
    let onNewRequest: () -> Void

    var body: some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(branch.name).font(.body.weight(.semibold)).lineLimit(1).truncationMode(.middle)
                Text([branch.title, branch.author, branch.updated?.formatted(.relative(presentation: .named)) ?? ""]
                        .filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.callout).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 12)
            Button(repo.host == .github ? "New PR…" : "New MR…", action: onNewRequest)
                .help("Review the branch, target, and title before creating the request")
        }
        .padding(14)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 10))
    }
}

struct SectionHeader: View {
    let title: String
    var detail: String?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.headline)
            if let detail { Text(detail).font(.subheadline).foregroundStyle(.secondary).monospacedDigit() }
            Spacer()
        }
        .padding(.horizontal, 20)
        .padding(.top, 18)
        .padding(.bottom, 10)
    }
}

struct ShipMenu: View {
    @ObservedObject private var store = Store.shared
    let mr: OpenMR

    private var choice: Binding<String> {
        Binding(get: { store.destChoice[mr.id] ?? mr.target }, set: { store.destChoice[mr.id] = $0 })
    }

    private var options: [String] {
        mr.target == "dev" ? ["dev"] + (store.prodBranches[mr.project] ?? []) : [mr.target]
    }

    var body: some View {
        HStack(spacing: 6) {
            Picker("Destination", selection: choice) {
                ForEach(options, id: \.self) { b in
                    Text(b == mr.target ? "→ \(b)" : "→ \(b) via dev").tag(b)
                }
            }
            .labelsHidden()
            .pickerStyle(.menu)
            .fixedSize()
            .help("Where this ends up. \(mr.target) merges only into \(mr.target); a production branch merges into dev first, then promotes dev.")
            if mr.isDraft {
                Button("Mark Ready") { Task { await store.markReady(mr) } }
                    .fixedSize()
                    .help("Take this draft out of draft so it can be merged")
            } else {
                Button("Ship") {
                    let dest = choice.wrappedValue
                    store.ship(mr.web_url, to: dest == mr.target ? nil : dest)
                    store.destChoice[mr.id] = nil
                }
                .fixedSize()
                .disabled(!mr.canShip)
                .help(mr.canShip ? "Ship to \(choice.wrappedValue)" : "Resolve the conflict first")
            }
        }
        .task(id: mr.project) { if mr.target == "dev" { _ = await store.destinations(for: mr.project) } }
    }
}

struct StatusText: View {
    let text: String
    let tone: Tone

    var body: some View {
        Text(text).foregroundStyle(color).fontWeight(tone == .good || tone == .bad ? .medium : .regular)
    }

    private var color: Color {
        switch tone {
        case .good: return .green
        case .busy: return .orange
        case .bad: return .red
        case .muted: return .secondary
        }
    }
}

struct RunRow: View {
    let run: Run
    let eta: TimeInterval?
    let isSelected: Bool
    var compact = false

    var body: some View {
        Group {
            if compact {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top, spacing: 12) {
                        titleBlock
                        Spacer(minLength: 0)
                        timingBlock
                    }
                    LineDiagram(run: run, color: Lines.color(run.repo), showLabels: false)
                        .frame(height: 20)
                        .opacity(run.isRunning || run.stopReason != nil ? 1 : 0.55)
                }
            } else {
                HStack(spacing: 16) {
                    titleBlock.frame(width: 260, alignment: .leading)
                    LineDiagram(run: run, color: Lines.color(run.repo), showLabels: true)
                        .frame(height: 40)
                        .opacity(run.isRunning || run.stopReason != nil ? 1 : 0.55)
                    timingBlock.frame(width: 84, alignment: .trailing)
                }
            }
        }
        .padding(.horizontal, 12)
        .frame(height: compact ? 86 : 72)
        .background(isSelected ? Color.accentColor.opacity(0.14) : Color.clear, in: RoundedRectangle(cornerRadius: 8))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(run.iid.isEmpty ? "" : "\(run.mark)\(run.iid) ")\(run.title), \(subtitle), \(trailing), \(run.duration.clock) elapsed")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(run.iid.isEmpty ? run.title : "\(run.mark)\(run.iid) \(run.title)")
                .font(.body.weight(.semibold))
                .lineLimit(1)
            Text(subtitle).font(.callout).foregroundStyle(run.stopReason != nil ? .red : .secondary).lineLimit(compact ? 1 : 2)
                .help(run.stopReason ?? "")
        }
    }

    private var timingBlock: some View {
        VStack(alignment: .trailing, spacing: 3) {
            Text(trailing).font(.body.weight(.medium)).monospacedDigit()
                .foregroundStyle(run.finishedOK ? Color.green : run.stopReason != nil ? .red : .primary)
            Text(run.duration.clock).font(.callout).foregroundStyle(.secondary).monospacedDigit()
        }
    }

    private var subtitle: String {
        if let reason = run.stopReason { return reason }
        return "\(run.repo) · \(run.finishedOK ? run.resultLabel : run.statusLabel)"
    }

    private var trailing: String {
        if run.isRunning {
            if run.current == .devCI && run.done[.dev] != nil { return "Merged" }
            if run.current == .prdCI && run.done[.prd] != nil { return "Merged" }
            return eta.map { "~\(max(1, Int($0 / 60))) min" } ?? "Moving"
        }
        return run.finishedOK ? "Done" : run.outcome.label
    }
}

struct LineDiagram: View {
    let run: Run
    let color: Color
    let showLabels: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var stations: [Station] { run.stations }
    private func index(_ s: Station) -> Int { stations.firstIndex(of: s) ?? 0 }

    private var reach: Int {
        if run.isRunning || run.stopReason != nil { return index(run.current) }
        return stations.lastIndex { run.done[$0] != nil } ?? 0
    }

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let step = (w - 24) / CGFloat(stations.count - 1)
            let y: CGFloat = showLabels ? 12 : geo.size.height / 2
            let stoppedAt = run.stopReason != nil ? run.current : nil
            ZStack(alignment: .topLeading) {
                ForEach(0..<(stations.count - 1), id: \.self) { i in
                    let gap: CGFloat = showLabels ? 8 : 6
                    let x0 = 12 + step * CGFloat(i) + gap
                    let travelled = i < reach
                    Capsule().fill(travelled ? (stoppedAt == nil ? color : color.opacity(0.45)) : Color.secondary.opacity(0.35))
                        .frame(width: max(0, step - 2 * gap), height: travelled ? 6 : 2)
                        .offset(x: x0, y: y - (travelled ? 3 : 1))
                }
                ForEach(stations, id: \.self) { station in
                    let x = 12 + step * CGFloat(index(station))
                    StationDot(state: state(of: station, stoppedAt: stoppedAt), color: color)
                        .position(x: x, y: y)
                    if showLabels {
                        Text(run.label(station))
                            .font(.caption)
                            .foregroundStyle(station == run.current && run.isRunning ? .primary : .secondary)
                            .fixedSize()
                            .position(x: x, y: y + 22)
                    }
                }
                if run.isRunning {
                    let x = 12 + step * CGFloat(index(run.current))
                    let size: CGFloat = showLabels ? 20 : 14
                    if !reduceMotion {
                        TimelineView(.animation) { ctx in
                            let t = ctx.date.timeIntervalSinceReferenceDate
                            let pulse = CGFloat(t.truncatingRemainder(dividingBy: 1.6) / 1.6)
                            ZStack(alignment: .topLeading) {
                                if run.current != stations.last {
                                    Path { p in
                                        p.move(to: CGPoint(x: x, y: y))
                                        p.addLine(to: CGPoint(x: x + step, y: y))
                                    }
                                    .stroke(color, style: StrokeStyle(lineWidth: 4, lineCap: .round, dash: [3, 9],
                                                                      dashPhase: -CGFloat((t * 24).truncatingRemainder(dividingBy: 12))))
                                }
                                Circle().stroke(color.opacity(Double(1 - pulse)), lineWidth: 2)
                                    .frame(width: size + pulse * 18, height: size + pulse * 18)
                                    .position(x: x, y: y)
                            }
                        }
                    }
                    Circle().fill(color)
                        .frame(width: size, height: size)
                        .shadow(color: color.opacity(0.55), radius: 5, y: 1)
                        .position(x: x, y: y)
                }
            }
            .animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: run.current)
        }
        .accessibilityHidden(true)
    }

    private func state(of station: Station, stoppedAt: Station?) -> StationDot.State {
        if station == stoppedAt { return .stopped }
        if run.finishedOK && station == stations.last { return .finished }
        if run.done[station] != nil { return .passed }
        return .ahead
    }
}

struct StationDot: View {
    enum State { case passed, ahead, stopped, finished }
    let state: State
    let color: Color

    var body: some View {
        switch state {
        case .passed:
            Circle().stroke(color, lineWidth: 3).frame(width: 13, height: 13)
        case .ahead:
            Circle().stroke(Color.secondary.opacity(0.45), lineWidth: 2).frame(width: 11, height: 11)
        case .finished:
            Circle().fill(Color.green).frame(width: 20, height: 20)
                .overlay(Image(systemName: "checkmark").font(.system(size: 9, weight: .heavy)).foregroundStyle(.white))
        case .stopped:
            Circle().fill(Color.red).frame(width: 18, height: 18)
                .overlay(Image(systemName: "xmark").font(.system(size: 8, weight: .heavy)).foregroundStyle(.white))
        }
    }
}

struct RunInspector: View {
    @ObservedObject private var store = Store.shared
    let run: Run

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Circle().fill(Lines.color(run.repo)).frame(width: 9, height: 9)
                        Text(run.repo).foregroundStyle(.secondary)
                    }
                    Text(run.iid.isEmpty ? run.title : "\(run.mark)\(run.iid) \(run.title)").font(.title3.weight(.semibold))
                    Text(run.statusLabel + " · started " + run.started.formatted(date: .omitted, time: .shortened))
                        .foregroundStyle(.secondary)
                    if let reason = run.stopReason {
                        Text(reason).foregroundStyle(.red).padding(.top, 2)
                    }
                }
                HStack {
                    if run.isRunning {
                        Button("Stop", role: .destructive) { store.stop(run) }
                    }
                    if let url = run.webURL, !run.iid.isEmpty {
                        Button(run.isGitHub ? "Open in GitHub" : "Open in GitLab") { NSWorkspace.shared.open(url) }
                    }
                    Button("Show Log") { NSWorkspace.shared.open(run.log) }
                }
                PipelineActions(run: run).id(run.id)
                Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 7) {
                    ForEach(run.stations, id: \.self) { station in
                        GridRow {
                            Text(run.label(station))
                            Text(splitText(station)).monospacedDigit().foregroundStyle(.secondary)
                                .gridColumnAlignment(.trailing)
                        }
                    }
                }
                if !run.riders.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Going to prd with it · \(run.riders.count)").font(.headline)
                        ForEach(run.riders, id: \.self) { rider in
                            Text(rider).font(.callout).lineLimit(2)
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Log").font(.headline)
                    Text(run.lines.suffix(14).joined(separator: "\n"))
                        .font(.system(.caption, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func splitText(_ station: Station) -> String {
        if let s = run.split(station) { return s.clock }
        if station == run.current && run.isRunning { return "now" }
        return "—"
    }
}

struct HistoryView: View {
    @ObservedObject private var store = Store.shared
    @Binding var selected: Run.ID?
    let stoppedOnly: Bool

    private var finished: [Run] { stoppedOnly ? store.stoppedRuns : store.runs.filter { $0.outcome == .live || $0.outcome == .onDev } }

    var body: some View {
        if finished.isEmpty {
            if stoppedOnly {
                ContentUnavailableView("Nothing stopped", systemImage: "checkmark.circle", description: Text("When a ship stops, it stays here with the reason until you ship it again."))
            } else {
                ContentUnavailableView("Nothing shipped yet", systemImage: "clock.arrow.circlepath", description: Text("Finished ships show up here with how long each one took."))
            }
        } else {
            Table(finished, selection: $selected) {
                TableColumn("When") { run in Text(run.started.formatted(.relative(presentation: .named))) }
                    .width(min: 100, ideal: 130)
                TableColumn("MR") { run in Text("\(run.mark)\(run.iid) \(run.title)").lineLimit(1) }
                    .width(min: 240, ideal: 380)
                TableColumn("Line") { run in
                    HStack(spacing: 6) {
                        Circle().fill(Lines.color(run.repo)).frame(width: 8, height: 8)
                        Text(run.repo).lineLimit(1)
                    }
                }
                TableColumn("Outcome") { run in
                    StatusText(text: run.statusLabel, tone: run.finishedOK ? .good : run.stopReason != nil ? .bad : .muted)
                        .help(run.stopReason ?? "")
                }
                TableColumn("Took") { run in Text(run.duration.clock).monospacedDigit() }
                    .width(70)
            }
        }
    }
}

struct MenuBarView: View {
    @ObservedObject private var store = Store.shared
    @Environment(\.openWindow) private var openWindow
    @State private var atLogin = SMAppService.mainApp.status == .enabled

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Weaver").font(.headline)
                Spacer()
                Text(store.activeCount == 0 ? "Nothing moving" : "\(store.activeCount) moving")
                    .foregroundStyle(.secondary).monospacedDigit()
            }
            .padding(14)
            if !store.liveRuns.isEmpty {
                Divider()
                VStack(spacing: 10) {
                    ForEach(store.liveRuns.prefix(6)) { run in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("\(run.mark)\(run.iid) \(run.title)").lineLimit(1)
                                Spacer()
                                Text(run.statusLabel).lineLimit(1)
                                    .foregroundStyle(run.stopReason != nil ? .red : .secondary)
                            }
                            .font(.callout)
                            LineDiagram(run: run, color: Lines.color(run.repo), showLabels: false)
                                .frame(height: 20)
                        }
                    }
                }
                .padding(14)
            }
            if let notice = store.notice {
                Text(notice).font(.callout).foregroundStyle(.secondary).padding(.horizontal, 14).padding(.bottom, 10)
            }
            Divider()
            VStack(alignment: .leading, spacing: 2) {
                MenuRow(title: "Ship from Clipboard", shortcut: "⇧⌘V") { store.shipFromClipboard() }
                MenuRow(title: "Refresh", shortcut: "⌘R") { Task { await store.refreshAll() } }
                    .disabled(store.loadingMRs)
                MenuRow(title: "Open Weaver") {
                    openWindow(id: "main")
                    NSApp.activate(ignoringOtherApps: true)
                }
                Toggle("Open at Login", isOn: $atLogin)
                    .toggleStyle(.checkbox)
                    .padding(.horizontal, 8).padding(.vertical, 5)
                    .onChange(of: atLogin) { _, on in
                        do { try on ? SMAppService.mainApp.register() : SMAppService.mainApp.unregister() } catch { atLogin = !on }
                    }
                MenuRow(title: "Quit Weaver") { NSApp.terminate(nil) }
            }
            .padding(6)
        }
        .frame(width: 380)
    }
}

struct MenuRow: View {
    let title: String
    var shortcut: String?
    let action: () -> Void
    @State private var hover = false

    var body: some View {
        Button(action: action) {
            HStack {
                Text(title)
                Spacer()
                if let shortcut { Text(shortcut).foregroundStyle(.secondary) }
            }
            .padding(.horizontal, 8).padding(.vertical, 5)
            .contentShape(Rectangle())
            .background(hover ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 5))
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

func open(_ url: String) {
    if let u = URL(string: url) { NSWorkspace.shared.open(u) }
}

struct CreateRequestSheet: View {
    private struct ComparisonKey: Hashable {
        let project: String
        let source: String
        let target: String
    }

    @ObservedObject private var store = Store.shared
    @Environment(\.dismiss) private var dismiss
    let initialRepo: Repo?
    @State private var selectedProject: String
    @State private var source: String
    @State private var target = ""
    @State private var title: String
    @State private var targetEdited = false
    @State private var isCreating = false
    @State private var error: String?
    @State private var createdURL: String?
    @State private var preview: RequestDiff?
    @State private var previewError: String?
    @State private var previewKey: ComparisonKey?
    @State private var loadingKey: ComparisonKey?

    private let initialTarget: String?

    init(initialRepo: Repo?, initialBranch: Branch?, initialTarget: String? = nil) {
        self.initialRepo = initialRepo
        self.initialTarget = initialTarget
        _selectedProject = State(initialValue: initialRepo?.project ?? Store.shared.repos.first?.project ?? "")
        _source = State(initialValue: initialBranch?.name ?? "")
        _title = State(initialValue: initialBranch?.title ?? "")
        _target = State(initialValue: initialTarget ?? "")
    }

    private var repo: Repo? {
        store.repos.first { $0.project == selectedProject }
            ?? (initialRepo?.project == selectedProject ? initialRepo : nil)
    }
    private var requestName: String { repo?.host == .github ? "pull request" : "merge request" }
    private var requestMark: String { repo?.host == .github ? "PR" : "MR" }
    private var sourceName: String { source.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var targetName: String { target.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var requestTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var comparisonKey: ComparisonKey? {
        guard let repo, !sourceName.isEmpty, !targetName.isEmpty, sourceName != targetName else { return nil }
        return ComparisonKey(project: repo.project, source: sourceName, target: targetName)
    }
    private var canCreate: Bool {
        repo != nil && !sourceName.isEmpty && !targetName.isEmpty && sourceName != targetName
            && !requestTitle.isEmpty && !isCreating && loadingKey == nil
            && !(previewKey == comparisonKey && preview?.files.isEmpty == true && preview?.incomplete == false)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(createdURL == nil ? "New \(requestName)" : "\(requestMark) created")
                .font(.title2.weight(.semibold))
                .padding(.horizontal, 24).padding(.top, 22)
            if let createdURL {
                VStack(alignment: .leading, spacing: 14) {
                    Text("\(requestTitle) is open. You can review it in \(repo?.host.name ?? "your browser") before shipping.")
                        .foregroundStyle(.secondary)
                    Button("Open in \(repo?.host.name ?? "browser")") { open(createdURL) }
                    Text(createdURL).font(.callout).textSelection(.enabled).foregroundStyle(.secondary)
                }
                .padding(24)
            } else {
                Form {
                    if store.repos.isEmpty && initialRepo == nil {
                        Text("No watched repositories yet. Add a group or organisation in Accounts, then refresh.")
                            .foregroundStyle(.secondary)
                    } else {
                        Picker("Repository", selection: $selectedProject) {
                            ForEach(store.repos) { candidate in
                                Text("\(candidate.host.name) · \(candidate.path)").tag(candidate.project)
                            }
                        }
                        if let repo {
                            TextField("Source branch", text: $source, prompt: Text("Branch with your changes"))
                            if let branches = store.branches[repo.project], !branches.isEmpty {
                                Menu("Choose a recent branch") {
                                    ForEach(branches) { branch in
                                        Button(branch.name) {
                                            let previousTitle = branches.first { $0.name == source }?.title
                                            if title.isEmpty || title == previousTitle { title = branch.title }
                                            source = branch.name
                                        }
                                    }
                                }
                            }
                            TextField("Target branch", text: Binding(
                                get: { target },
                                set: { target = $0; targetEdited = true }
                            ), prompt: Text(repo.defaultBranch))
                            TextField("Title", text: $title, prompt: Text("Summarise the change"))
                            Text("Creates the \(requestName) for review. Nothing merges or ships yet.")
                                .font(.callout).foregroundStyle(.secondary)
                            if !sourceName.isEmpty && sourceName == targetName {
                                Text("Choose different source and target branches.").foregroundStyle(.red)
                            }
                            Button(preview == nil ? "Preview changes" : "Refresh preview") {
                                Task { await loadPreview() }
                            }
                            .disabled(comparisonKey == nil || loadingKey != nil)
                            if loadingKey != nil { ProgressView("Loading changes…") }
                            if let previewError {
                                Text("Couldn't preview changes: \(previewError)")
                                    .foregroundStyle(.red).textSelection(.enabled)
                            }
                            if let preview, previewKey == comparisonKey {
                                VStack(alignment: .leading, spacing: 10) {
                                    Text("\(preview.files.count) files · +\(preview.additions) −\(preview.deletions) · \(preview.aheadCommits) commits")
                                        .font(.headline).monospacedDigit()
                                    if !preview.commits.isEmpty {
                                        DisclosureGroup("Commits going to \(targetName) · \(preview.commits.count)") {
                                            VStack(alignment: .leading, spacing: 4) {
                                                ForEach(Array(preview.commits.enumerated()), id: \.offset) { _, line in
                                                    Text(line).font(.callout).lineLimit(2).textSelection(.enabled)
                                                }
                                            }
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        }
                                    }
                                    if preview.files.isEmpty && !preview.incomplete {
                                        Text("There are no file changes between these branches.")
                                            .foregroundStyle(.orange)
                                    }
                                    if preview.incomplete {
                                        Text("This comparison may omit changes. Review the full diff in \(repo.host.name).")
                                            .foregroundStyle(.orange)
                                    }
                                    if let url = preview.webURL, url.hasPrefix("https://") {
                                        Button("Open full comparison in \(repo.host.name)") { open(url) }
                                    }
                                    ForEach(preview.files) { file in
                                        DisclosureGroup {
                                            if let patch = file.patch {
                                                DiffPreview(patch: patch)
                                                if file.patchIsTruncated {
                                                    Text("Patch shortened here. Open the full comparison to review the rest.")
                                                        .font(.callout).foregroundStyle(.orange)
                                                }
                                            } else {
                                                Text("Patch unavailable for this file. Review it in \(repo.host.name).")
                                                    .font(.callout).foregroundStyle(.secondary)
                                            }
                                        } label: {
                                            HStack(spacing: 8) {
                                                Image(systemName: "doc.text")
                                                    .foregroundStyle(.secondary)
                                                Text(file.path)
                                                    .font(.system(.callout, design: .monospaced))
                                                    .lineLimit(1).truncationMode(.middle)
                                                Spacer(minLength: 8)
                                                Text(file.change).foregroundStyle(.secondary)
                                                Text("+\(file.additions)").foregroundStyle(.green).monospacedDigit()
                                                Text("−\(file.deletions)").foregroundStyle(.red).monospacedDigit()
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if let error {
                        Text(error).foregroundStyle(.red).textSelection(.enabled)
                    }
                    if isCreating { ProgressView("Creating \(requestMark)…") }
                }
                .formStyle(.grouped)
            }
        }
        .frame(width: 620)
        .frame(maxHeight: 700)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button(createdURL == nil ? "Cancel" : "Done") { dismiss() }
                    .disabled(isCreating)
            }
            if createdURL == nil {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create \(requestMark)") { Task { await create() } }
                        .disabled(!canCreate)
                }
            }
        }
        .interactiveDismissDisabled(isCreating)
        .task(id: selectedProject) {
            guard let repo else { return }
            if initialTarget != nil, repo.project == initialRepo?.project, target == initialTarget {
                await loadPreview()
                return
            }
            targetEdited = false
            target = repo.defaultBranch
            let suggested = await store.preferredRequestTarget(for: repo)
            if selectedProject == repo.project && !targetEdited { target = suggested }
        }
        .onChange(of: selectedProject) { old, new in
            if !old.isEmpty && old != new {
                source = ""
                title = ""
                error = nil
            }
        }
        .onChange(of: comparisonKey) { _, _ in
            preview = nil
            previewKey = nil
            previewError = nil
            loadingKey = nil
        }
    }

    private func loadPreview() async {
        guard let repo, let key = comparisonKey, loadingKey == nil else { return }
        loadingKey = key
        previewError = nil
        do {
            let result = try await store.previewRequest(repo, source: key.source, target: key.target)
            guard loadingKey == key && comparisonKey == key else { return }
            preview = result
            previewKey = key
        } catch {
            guard loadingKey == key && comparisonKey == key else { return }
            previewError = error.localizedDescription
        }
        loadingKey = nil
    }

    private func create() async {
        guard canCreate, let repo else { return }
        isCreating = true
        error = nil
        do {
            createdURL = try await store.createRequest(repo, source: sourceName, target: targetName, title: requestTitle)
        } catch {
            self.error = error.localizedDescription
        }
        isCreating = false
    }
}

struct DiffPreview: View {
    let patch: String

    private static let charWidth: CGFloat = 6.6
    private static let fontSize: CGFloat = 11

    private var lines: [Substring] { patch.split(separator: "\n", omittingEmptySubsequences: false) }
    private var width: CGFloat { CGFloat(lines.map(\.count).max() ?? 0) * Self.charWidth }

    var body: some View {
        ScrollView(.vertical) {
            ScrollView(.horizontal) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        Text(line.isEmpty ? " " : String(line))
                            .font(.system(size: Self.fontSize, design: .monospaced))
                            .foregroundStyle(foreground(line))
                            .textSelection(.enabled)
                            .fixedSize(horizontal: true, vertical: false)
                            .frame(minWidth: width, alignment: .leading)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 1)
                            .background(background(line))
                    }
                }
                .padding(.vertical, 4)
            }
        }
        .frame(maxHeight: 320)
        .background(Color.primary.opacity(0.03))
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.08)))
        .accessibilityLabel("Diff")
    }

    private func foreground(_ line: Substring) -> Color {
        if line.hasPrefix("+++") || line.hasPrefix("---") { return .secondary }
        if line.hasPrefix("+") { return .green }
        if line.hasPrefix("-") { return .red }
        if line.hasPrefix("@@") { return .accentColor }
        return .primary
    }

    private func background(_ line: Substring) -> Color {
        if line.hasPrefix("+++") || line.hasPrefix("---") { return .clear }
        if line.hasPrefix("+") { return .green.opacity(0.10) }
        if line.hasPrefix("-") { return .red.opacity(0.10) }
        if line.hasPrefix("@@") { return Color.accentColor.opacity(0.08) }
        return .clear
    }
}

struct ShipSheet: View {
    @ObservedObject private var store = Store.shared
    @Environment(\.dismiss) private var dismiss
    var initialURL: String?
    @State private var url = ""
    @State private var destination = "target"

    private var valid: Bool { Store.isRequestLink(url) }

    var body: some View {
        Form {
            TextField("Link", text: $url, prompt: Text("GitLab MR or GitHub PR link"))
            Picker("Destination", selection: $destination) {
                Text("Its target branch only (usually dev)").tag("target")
                Divider()
                ForEach(["prd", "main", "master"], id: \.self) { Text("\($0), via dev").tag($0) }
            }
            Text("Via dev: merges into dev, waits for the dev pipeline, then promotes dev to that branch.")
                .font(.callout).foregroundStyle(.secondary)
            if !url.isEmpty && !Store.isRequestLink(url) {
                Text("That isn't a GitLab MR or GitHub PR link.").foregroundStyle(.red)
            }
        }
        .formStyle(.grouped)
        .frame(width: 460)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button(destination == "target" ? "Merge" : "Ship to \(destination)") {
                    store.ship(url.trimmingCharacters(in: .whitespacesAndNewlines), to: destination == "target" ? nil : destination)
                    dismiss()
                }
                .disabled(!valid)
            }
        }
        .onAppear {
            let clip = NSPasteboard.general.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if let initialURL { url = initialURL } else if Store.isRequestLink(clip) { url = clip }
        }
    }
}

struct AccountsPanel: View {
    @ObservedObject private var store = Store.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Host.allCases) { host in
                HStack(spacing: 6) {
                    AccountIcon(account: store.accounts[host] ?? .checking)
                    Text(host.name)
                    Spacer()
                    Text(store.me(host) ?? (store.accounts[host] == .checking ? "Checking…" : "Not signed in"))
                        .foregroundStyle(.secondary).lineLimit(1)
                }
                .font(.callout)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct AccountIcon: View {
    let account: Account

    var body: some View {
        switch account {
        case .signedIn: Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
        case .checking: Image(systemName: "circle.dotted").foregroundStyle(.secondary)
        case .signedOut, .missingTool: Image(systemName: "exclamationmark.circle.fill").foregroundStyle(.orange)
        case .offline: Image(systemName: "wifi.exclamationmark").foregroundStyle(.orange)
        }
    }
}

struct AccountsView: View {
    @ObservedObject private var store = Store.shared
    let onboarding: Bool
    @State private var signingOut: Host?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(onboarding ? "Welcome to Weaver" : "Accounts").font(.largeTitle.weight(.semibold))
                    Text(onboarding
                         ? "Weaver merges your merge requests once their pipelines pass, then promotes dev to production and waits for that pipeline too. It works through your own GitLab and GitHub sign-ins; it never sees your password or token."
                         : "Manage your GitLab and GitHub sign-ins and the repositories Weaver watches.")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: 620, alignment: .leading)
                }
                if onboarding {
                    HStack(alignment: .top, spacing: 16) {
                        Step(n: 1, title: "Sign in", text: "To GitLab, GitHub, or both. Terminal opens and finishes the sign-in in your browser.", done: store.anySignedIn)
                        Step(n: 2, title: "Pick what to watch", text: "The groups and organisations whose repos and merge requests Weaver lists.", done: !store.repos.isEmpty)
                        Step(n: 3, title: "Ship", text: "Choose Ship on a ready merge request. Weaver tells you when it's live or why it stopped.", done: !store.runs.isEmpty)
                    }
                } else {
                    HStack(spacing: 10) {
                        Image(systemName: summarySymbol)
                            .foregroundStyle(summaryColor)
                            .font(.title3)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(summaryTitle).font(.headline)
                            Text(summaryDetail).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if store.loadingMRs { ProgressView().controlSize(.small) }
                        Button {
                            Task { await store.refreshAll() }
                        } label: {
                            Label("Check connections", systemImage: "arrow.clockwise")
                        }
                        .disabled(store.loadingMRs)
                        .help("Refresh accounts and watched repositories")
                    }
                }
                ForEach(Host.allCases) { host in
                    HostCard(host: host, signingOut: $signingOut)
                }
                if onboarding {
                    HStack {
                        Button("Check Again") { Task { await store.refreshAll() } }
                        if store.loadingMRs { ProgressView().controlSize(.small) }
                    }
                }
            }
            .padding(28)
            .frame(maxWidth: 820, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .confirmationDialog("Sign out of \(signingOut?.name ?? "")?", isPresented: Binding(get: { signingOut != nil }, set: { if !$0 { signingOut = nil } }), presenting: signingOut) { host in
            Button("Sign Out", role: .destructive) { store.signOut(host) }
        } message: { host in
            Text("This signs \(host.tool) out on this Mac, so other tools that use \(host.tool) are signed out too.")
        }
    }

    private var summaryTitle: String {
        if !store.offlineHosts.isEmpty { return "Connection interrupted" }
        if !store.anySignedIn { return "Sign in to get started" }
        if store.repos.isEmpty { return "Choose what to watch" }
        return "Ready to ship"
    }

    private var summaryDetail: String {
        if !store.offlineHosts.isEmpty { return "Weaver will retry automatically. Check the account details below." }
        if !store.anySignedIn { return "Connect GitLab or GitHub below." }
        if store.repos.isEmpty { return "Add a group or organisation below to see its repositories." }
        return "\(store.repos.count) repositories available across your connected accounts."
    }

    private var summarySymbol: String {
        store.anySignedIn && !store.repos.isEmpty && store.offlineHosts.isEmpty
            ? "checkmark.circle.fill" : "exclamationmark.circle.fill"
    }

    private var summaryColor: Color {
        store.anySignedIn && !store.repos.isEmpty && store.offlineHosts.isEmpty ? .green : .orange
    }
}

struct Step: View {
    let n: Int
    let title: String
    let text: String
    let done: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                ZStack {
                    Circle().fill(done ? Color.green : Color.secondary.opacity(0.25)).frame(width: 24, height: 24)
                    if done {
                        Image(systemName: "checkmark").font(.caption.weight(.bold)).foregroundStyle(.white)
                    } else {
                        Text("\(n)").font(.callout.weight(.semibold))
                    }
                }
                Text(title).font(.headline)
            }
            Text(text).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct HostCard: View {
    @ObservedObject private var store = Store.shared
    let host: Host
    @Binding var signingOut: Host?
    @State private var newSource = ""

    private var sources: [String] { host == .gitlab ? store.gitlabGroups : store.githubOwners }

    var body: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    AccountIcon(account: store.accounts[host] ?? .checking).font(.title3)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(host.name).font(.headline)
                        Text(statusText).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if store.me(host) != nil {
                        Button("Switch Account…") { store.signIn(host) }
                        Button("Sign Out…") { signingOut = host }
                            .buttonStyle(.borderless)
                            .foregroundStyle(.secondary)
                            .help("Sign out of \(host.name) on this Mac")
                    } else if store.accounts[host] != .checking {
                        Button("Sign In to \(host.name)…") { store.signIn(host) }
                            .buttonStyle(.borderedProminent)
                    }
                }
                Divider()
                VStack(alignment: .leading, spacing: 8) {
                    Text(host == .gitlab ? "Groups to watch" : "Organisations to watch").font(.subheadline.weight(.semibold))
                    if host == .github, let mine = store.me(.github), !sources.contains(mine) {
                        HStack(spacing: 8) {
                            Text(mine).fontWeight(.medium)
                            Text("Automatically included").foregroundStyle(.secondary)
                            Spacer()
                            Text("\(repoCount(mine)) repos").foregroundStyle(.secondary).monospacedDigit()
                        }
                        .help("Always watched while you're signed in")
                    }
                    ForEach(sources, id: \.self) { source in
                        HStack(spacing: 8) {
                            Text(source).fontWeight(.medium)
                            Spacer()
                            Text("\(repoCount(source)) repos")
                                .foregroundStyle(.secondary).monospacedDigit()
                            Button("Stop watching") { remove(source) }
                                .buttonStyle(.borderless)
                                .foregroundStyle(.secondary)
                                .help("Stop watching \(source)")
                        }
                    }
                    HStack {
                        TextField(host == .gitlab ? "Add a group, e.g. my-company/backend" : "Add an organisation, e.g. my-company", text: $newSource)
                            .textFieldStyle(.roundedBorder)
                            .onSubmit(add)
                        Button(host == .gitlab ? "Add group" : "Add organisation", action: add)
                            .disabled(newSource.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
            .padding(8)
        }
    }

    private var statusText: String {
        switch store.accounts[host] ?? .checking {
        case .signedIn(let user): return "Signed in as \(user) with \(host.tool)"
        case .checking: return "Checking…"
        case .signedOut: return "Not signed in. Weaver uses \(host.tool), the official \(host.name) command-line tool."
        case .missingTool: return "\(host.tool) isn't installed. Signing in installs it with Homebrew first."
        case .offline: return "Can't reach \(host.name) right now. You're still signed in; Weaver retries every 30 seconds."
        }
    }

    private func repoCount(_ source: String) -> Int {
        store.repos.filter { $0.host == host && $0.path.hasPrefix(source + "/") }.count
    }

    private func add() {
        let v = newSource.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !v.isEmpty, !sources.contains(v) else { return }
        if host == .gitlab { store.gitlabGroups.append(v) } else { store.githubOwners.append(v) }
        newSource = ""
        Task { await store.refreshAll() }
    }

    private func remove(_ v: String) {
        if host == .gitlab { store.gitlabGroups.removeAll { $0 == v } } else { store.githubOwners.removeAll { $0 == v } }
        Task { await store.refreshAll() }
    }
}

extension Store {
    var repoGroups: [RepoGroup] {
        var order: [String] = []
        var groups: [String: [Repo]] = [:]
        for repo in repos {
            let owner = String(repo.path.split(separator: "/").first ?? "")
            let key = "\(repo.host.rawValue)/\(owner)"
            if groups[key] == nil { order.append(key) }
            groups[key, default: []].append(repo)
        }
        return order.map { key in
            let repos = groups[key]!
            let owner = String(repos[0].path.split(separator: "/").first ?? "")
            return RepoGroup(id: key, host: repos[0].host,
                             owner: repos[0].host == .github && owner == me(.github) ? "Your repositories" : owner,
                             repos: repos)
        }
    }
}

struct RepoGroup: Identifiable {
    let id: String
    let host: Host
    let owner: String
    let repos: [Repo]
}

struct GroupedMRList: View {
    @ObservedObject private var store = Store.shared
    let mrs: [OpenMR]
    @Binding var selection: OpenMR.ID?

    private var groups: [(project: String, repo: String, mrs: [OpenMR])] {
        Dictionary(grouping: mrs, by: \.project)
            .map { ($0.key, $0.value[0].repo, $0.value.sorted { $0.iid > $1.iid }) }
            .sorted { $0.repo.localizedCaseInsensitiveCompare($1.repo) == .orderedAscending }
    }

    var body: some View {
        List(selection: $selection) {
            ForEach(groups, id: \.project) { group in
                Section {
                    ForEach(group.mrs) { mr in GroupedMRRow(mr: mr).tag(mr.id) }
                } header: {
                    HStack(spacing: 8) {
                        Circle().fill(Lines.color(group.repo)).frame(width: 10, height: 10)
                        Text(group.repo).font(.headline).foregroundStyle(.primary)
                        Text(owner(group.project)).foregroundStyle(.secondary)
                        Spacer()
                        Text("\(group.mrs.count) open").foregroundStyle(.secondary).monospacedDigit()
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .listStyle(.inset(alternatesRowBackgrounds: false))
    }

    private func owner(_ project: String) -> String {
        let path = project.hasPrefix("github.com/") ? String(project.dropFirst(11)) : project
        return (project.hasPrefix("github.com/") ? "GitHub · " : "GitLab · ") + (path.split(separator: "/").first.map(String.init) ?? "")
    }
}

struct GroupedMRRow: View {
    @ObservedObject private var store = Store.shared
    let mr: OpenMR

    var body: some View {
        HStack(spacing: 14) {
            Text(verbatim: "\(mr.mark)\(mr.iid)").monospacedDigit().foregroundStyle(.secondary)
                .frame(width: 56, alignment: .leading)
            Text(mr.title).lineLimit(1).layoutPriority(1).frame(minWidth: 180, alignment: .leading)
            Spacer(minLength: 12)
            AgeText(mr: mr).frame(width: 44, alignment: .trailing)
            Text(mr.author).lineLimit(1).foregroundStyle(.secondary).frame(maxWidth: 130, alignment: .leading)
            StatusText(text: mr.status.text, tone: mr.status.tone).frame(width: 120, alignment: .leading)
            ShipMenu(mr: mr).frame(width: 190, alignment: .trailing)
        }
        .padding(.vertical, 3)
        .padding(.leading, 18)
        .contextMenu {
            if mr.isDraft {
                Button("Mark Ready") { Task { await store.markReady(mr) } }
            } else {
                Button("Merge into \(mr.target)") { store.ship(mr.web_url) }.disabled(!mr.canShip)
            }
            Divider()
            Button(mr.isGitHub ? "Open in GitHub" : "Open in GitLab") { open(mr.web_url) }
            Button("Copy Link") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(mr.web_url, forType: .string)
            }
        }
    }
}

struct MRInspector: View {
    @ObservedObject private var store = Store.shared
    let mr: OpenMR
    @State private var open: Set<String> = []
    @State private var confirmProd = false
    @State private var playCheck: MRDetail.Check?
    @State private var pipelineBusy = false

    private var detail: MRDetail? { store.details[mr.id] }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Circle().fill(Lines.color(mr.repo)).frame(width: 8, height: 8)
                        Text(verbatim: "\(mr.repo)  \(mr.mark)\(mr.iid)").foregroundStyle(.secondary)
                    }
                    .font(.callout)
                    Text(mr.title).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                }
                .padding(.trailing, 24)
                if let error = store.detailErrors[mr.id] {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Couldn't load the details").font(.headline)
                        Text("\(mr.isGitHub ? "GitHub" : "GitLab") didn't answer. Usually a network hiccup.")
                            .foregroundStyle(.secondary)
                    }
                    .help(error)
                    Button("Try Again") { Task { await store.loadDetail(mr) } }
                } else if let d = detail {
                    VerdictCard(verdict: Verdict(mr: mr, detail: d))
                    HStack { MergeButtons(mr: mr, confirmProd: $confirmProd) }
                        .confirmationDialog("Merge \(mr.mark)\(mr.iid) into dev, then dev into \(store.prodBranches[mr.project]?.first ?? "prd")?", isPresented: $confirmProd) {
                            Button("Merge, then \(store.prodBranches[mr.project]?.first ?? "prd")") { store.ship(mr.web_url, to: store.prodBranches[mr.project]?.first) }
                        } message: {
                            Text("Everything already on dev goes out too, including teammates' merges.")
                        }
                    facts(d)
                    Divider()
                    section("checks", title: checksTitle(d), tone: checksTone(d), autoOpen: checksTone(d) == .bad) {
                        if checksTone(d) == .bad {
                            Button("Retry Failed Jobs") {
                                Task {
                                    pipelineBusy = true
                                    if await store.retryPipeline(project: mr.project, target: .request(mr.iid)) { await store.loadDetail(mr) }
                                    pipelineBusy = false
                                }
                            }
                            .disabled(pipelineBusy)
                        }
                        ForEach(d.checks.sorted { rank($0.tone) < rank($1.tone) }) { c in
                            HStack(spacing: 8) {
                                Button { if let u = c.url { Ship.open(u) } } label: {
                                    HStack(spacing: 8) {
                                        ToneDot(tone: c.tone)
                                        Text(c.name).lineLimit(1)
                                        Spacer()
                                        Text(c.status.lowercased()).foregroundStyle(.secondary)
                                    }
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                if c.status.lowercased() == "manual", c.jobID != nil {
                                    Button("Play…") { playCheck = c }.controlSize(.small).disabled(pipelineBusy)
                                }
                            }
                        }
                    }
                    .confirmationDialog("Play \(playCheck?.name ?? "job") on \(mr.mark)\(mr.iid)?",
                                        isPresented: Binding(get: { playCheck != nil }, set: { if !$0 { playCheck = nil } }),
                                        presenting: playCheck) { c in
                        Button("Play \(c.name)") {
                            Task {
                                pipelineBusy = true
                                if let job = c.jobID, await store.playJob(project: mr.project, job: job, name: c.name) { await store.loadDetail(mr) }
                                pipelineBusy = false
                            }
                        }
                    } message: { c in
                        Text("Starts the manual job \(c.name) in \(mr.repo) on GitLab.")
                    }
                    section("files", title: "\(d.files.count) file\(d.files.count == 1 ? "" : "s") changed", tone: nil, autoOpen: false) {
                        ForEach(d.files) { f in
                            DisclosureGroup {
                                if let patch = f.patch {
                                    DiffPreview(patch: patch)
                                    if f.patchIsTruncated {
                                        Text("Patch shortened here. Open it in \(mr.isGitHub ? "GitHub" : "GitLab") to review the rest.")
                                            .font(.callout).foregroundStyle(.orange)
                                    }
                                } else {
                                    Text("Patch unavailable for this file. Review it in \(mr.isGitHub ? "GitHub" : "GitLab").")
                                        .font(.callout).foregroundStyle(.secondary)
                                }
                            } label: {
                                HStack(spacing: 8) {
                                    Text(f.path.components(separatedBy: "/").last ?? f.path).lineLimit(1).truncationMode(.middle)
                                    Spacer(minLength: 8)
                                    Text(f.change).foregroundStyle(.secondary)
                                    Text("+\(f.additions)").foregroundStyle(.green).monospacedDigit()
                                    Text("−\(f.deletions)").foregroundStyle(.red).monospacedDigit()
                                }
                                .help(f.path)
                            }
                        }
                    }
                    section("commits", title: "\(d.commits.count) commit\(d.commits.count == 1 ? "" : "s")", tone: nil, autoOpen: false) {
                        ForEach(d.commits) { c in
                            Text(c.title).lineLimit(2).help("\(c.author) · \(c.date?.formatted() ?? "")")
                        }
                    }
                    if !d.description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        section("description", title: "Description", tone: nil, autoOpen: false) {
                            Text((try? AttributedString(markdown: d.description, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(d.description))
                                .textSelection(.enabled)
                        }
                    }
                    Divider()
                    HStack {
                        Button(mr.isGitHub ? "Open in GitHub" : "Open in GitLab") { Ship.open(mr.web_url) }
                        Button("Refresh") { Task { await store.loadDetail(mr) } }
                    }
                    .controlSize(.small)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .task(id: mr) { await store.loadDetail(mr) }
    }

    private func facts(_ d: MRDetail) -> some View {
        Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
            fact("Branch", "\(d.source) → \(d.target)")
            fact("Opened", (mr.age == "new" ? "just now" : "\(mr.age) ago") + " by \(mr.author)")
            fact("Size", "+\(d.additions) −\(d.deletions) in \(d.files.count) file\(d.files.count == 1 ? "" : "s")")
            fact("Reviews", d.approvedBy.isEmpty ? (d.review.isEmpty ? "None yet" : d.review) : "Approved by " + d.approvedBy.joined(separator: ", "))
            if d.comments > 0 { fact("Comments", "\(d.comments)") }
        }
        .font(.callout)
    }

    private func fact(_ label: String, _ value: String) -> some View {
        GridRow {
            Text(label).foregroundStyle(.secondary).gridColumnAlignment(.trailing)
            Text(value).lineLimit(2).textSelection(.enabled)
        }
    }

    private func section<Content: View>(_ id: String, title: String, tone: Tone?, autoOpen: Bool, @ViewBuilder content: @escaping () -> Content) -> some View {
        DisclosureGroup(isExpanded: Binding(get: { open.contains(id) || (autoOpen && !open.contains("-" + id)) },
                                            set: { on in
                                                if on { open.insert(id); open.remove("-" + id) } else { open.remove(id); open.insert("-" + id) }
                                            })) {
            VStack(alignment: .leading, spacing: 6) { content() }
                .font(.callout)
                .padding(.top, 6)
        } label: {
            HStack(spacing: 6) {
                if let tone { ToneDot(tone: tone) }
                Text(title).font(.headline)
            }
        }
    }

    private func checksTitle(_ d: MRDetail) -> String {
        let failed = d.checks.filter { $0.tone == .bad }.count
        let running = d.checks.filter { $0.tone == .busy }.count
        if d.checks.isEmpty { return "No checks" }
        if failed > 0 { return "\(failed) of \(d.checks.count) checks failed" }
        if running > 0 { return "\(running) of \(d.checks.count) checks running" }
        return "All \(d.checks.count) checks passed"
    }

    private func checksTone(_ d: MRDetail) -> Tone {
        if d.checks.contains(where: { $0.tone == .bad }) { return .bad }
        if d.checks.contains(where: { $0.tone == .busy }) { return .busy }
        return d.checks.isEmpty ? .muted : .good
    }

    private func rank(_ t: Tone) -> Int { t == .bad ? 0 : t == .busy ? 1 : t == .muted ? 2 : 3 }
}

struct Verdict {
    let title: String
    let detail: String
    let tone: Tone

    init(mr: OpenMR, detail d: MRDetail) {
        let failed = d.checks.filter { $0.tone == .bad }
        let running = d.checks.contains { $0.tone == .busy }
        if mr.statusText == "Conflict" {
            (title, detail, tone) = ("Has a merge conflict", "Fix it in \(mr.isGitHub ? "GitHub" : "GitLab"), then ship.", .bad)
        } else if !failed.isEmpty {
            (title, detail, tone) = ("\(failed.count == 1 ? "A check" : "\(failed.count) checks") failed",
                                     failed.prefix(3).map(\.name).joined(separator: ", ") + ". Fix and push before shipping.", .bad)
        } else if mr.isDraft {
            (title, detail, tone) = ("Still a draft", "Mark it ready first, then ship.", .muted)
        } else if d.review == "Changes requested" {
            (title, detail, tone) = ("Changes requested", "A reviewer asked for changes.", .bad)
        } else if !d.review.isEmpty {
            (title, detail, tone) = (d.review, "It can't merge until it's approved.", .busy)
        } else if running {
            (title, detail, tone) = ("Pipeline running", "Ship now and it merges as soon as it passes.", .busy)
        } else {
            (title, detail, tone) = ("Ready to ship", "Checks passed and nothing is blocking it.", .good)
        }
    }
}

struct VerdictCard: View {
    let verdict: Verdict

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).font(.title2).foregroundStyle(color)
            VStack(alignment: .leading, spacing: 2) {
                Text(verdict.title).font(.headline)
                Text(verdict.detail).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(color.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .combine)
    }

    private var icon: String {
        switch verdict.tone {
        case .good: return "checkmark.circle.fill"
        case .bad: return "exclamationmark.octagon.fill"
        case .busy: return "clock.fill"
        case .muted: return "pencil.circle.fill"
        }
    }

    private var color: Color {
        switch verdict.tone {
        case .good: return .green
        case .bad: return .red
        case .busy: return .orange
        case .muted: return .secondary
        }
    }
}

struct ToneDot: View {
    let tone: Tone

    var body: some View {
        Circle().fill(tone == .good ? Color.green : tone == .bad ? .red : tone == .busy ? .orange : .secondary)
            .frame(width: 8, height: 8)
    }
}

extension String {
    var nonEmpty: String? { isEmpty ? nil : self }
}

struct PromoteButton: View {
    @ObservedObject private var store = Store.shared
    let repo: Repo
    let onOpenRequest: (String) -> Void
    @State private var confirming = false

    private var prod: String? { store.prodBranches[repo.project]?.first }

    var body: some View {
        Group {
            if let prod {
                Menu("dev → \(prod)") {
                    Button("Open \(repo.host == .github ? "PR" : "MR") for Review…") { onOpenRequest(prod) }
                    Button("Promote Now…") { confirming = true }
                }
                .fixedSize()
                .help("Open a dev → \(prod) request to review first, or promote dev straight away")
                .confirmationDialog("Promote dev to \(prod) in \(repo.name)?", isPresented: $confirming) {
                    Button("Promote to \(prod)") { store.promote(repo.project, to: prod) }
                } message: {
                    Text("Everything on dev that isn't on \(prod) yet goes out, including your teammates' merges.")
                }
            }
        }
        .task(id: repo.project) { _ = await store.destinations(for: repo.project) }
    }
}

struct AgeText: View {
    let mr: OpenMR

    var body: some View {
        Text(mr.age)
            .monospacedDigit()
            .foregroundStyle(mr.isStale ? Color.orange : .secondary)
            .help(mr.ageHelp + (mr.isStale ? " · open more than 2 weeks" : ""))
    }
}

struct ConnectionBanner: View {
    @ObservedObject private var store = Store.shared

    var body: some View {
        let offline = store.offlineHosts
        let signedOut = store.signedOutHosts
        if !offline.isEmpty || !signedOut.isEmpty {
            HStack(spacing: 12) {
                Image(systemName: offline.isEmpty ? "person.crop.circle.badge.exclamationmark" : "wifi.exclamationmark")
                    .font(.title2).foregroundStyle(.orange)
                VStack(alignment: .leading, spacing: 2) {
                    Text(offline.isEmpty ? "Signed out of \(names(signedOut))" : "Can't reach \(names(offline))")
                        .font(.headline)
                    Text(offline.isEmpty ? "Sign in again to see and merge those merge requests."
                                         : "You're still signed in. Showing the last list; Weaver retries every 30 seconds.")
                        .font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Try Again") { Task { await store.refreshAll() } }
                ForEach(signedOut) { host in
                    Button("Sign In to \(host.name)…") { store.signIn(host) }.buttonStyle(.borderedProminent)
                }
            }
            .padding(14)
            .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private func names(_ hosts: [Host]) -> String { hosts.map(\.name).joined(separator: " and ") }
}

struct MergeButtons: View {
    @ObservedObject private var store = Store.shared
    let mr: OpenMR
    @Binding var confirmProd: Bool
    @State private var markingReady = false

    private var prod: String? { store.prodBranches[mr.project]?.first }
    private var activeRun: Run? {
        store.runs.first { $0.isRunning && $0.project == mr.project && $0.iid == String(mr.iid) }
    }
    private var completedRun: Run? { store.recentSuccessfulRun(for: mr) }

    var body: some View {
        if let activeRun {
            HStack(spacing: 10) {
                LineDiagram(run: activeRun, color: Lines.color(mr.repo), showLabels: false)
                    .frame(width: 110, height: 20)
                Text(shippingLabel(activeRun)).font(.callout.weight(.medium)).foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Shipping \(mr.mark)\(mr.iid): \(shippingLabel(activeRun))")
        } else if store.startingShips[mr.web_url] != nil {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("Starting…").font(.callout).foregroundStyle(.secondary)
            }
        } else if let completedRun {
            Label("Done · \(completedRun.resultLabel)", systemImage: "checkmark.circle.fill")
                .font(.callout.weight(.medium))
                .foregroundStyle(.green)
        } else if mr.isDraft {
            Button(markingReady ? "Marking Ready…" : "Mark Ready") {
                markingReady = true
                Task {
                    await store.markReady(mr)
                    markingReady = false
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(markingReady)
            .help("Take this draft out of draft so it can be merged")
        } else if mr.target == "dev" {
            Button("Merge to dev") { store.ship(mr.web_url) }
                .disabled(!mr.canShip)
            if let prod {
                Button("Dev, then \(prod)") { confirmProd = true }
                    .buttonStyle(.borderedProminent)
                    .disabled(!mr.canShip)
            }
        } else {
            Button("Merge into \(mr.target)") { store.ship(mr.web_url) }
                .buttonStyle(.borderedProminent)
                .disabled(!mr.canShip)
        }
    }

    private func shippingLabel(_ run: Run) -> String {
        switch run.current {
        case .mr, .dev: return "Merging…"
        case .devCI: return "Merged · checking dev CI"
        case .prd: return "Promoting…"
        case .prdCI: return "Merged · checking \(run.prodBranch) CI"
        case .live: return "Finishing…"
        }
    }
}

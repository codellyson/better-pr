import Foundation
import SwiftUI

/// The pipeline a request or a branch commit runs.
enum PipelineTarget: Equatable {
    case request(Int)
    case branch(String, sha: String?)
}

struct ManualJob: Identifiable, Hashable {
    let id: Int
    let name: String
    let stage: String
}

extension Run {
    /// Where the run stopped, as a pipeline Weaver can retry or unblock.
    var pipelineTarget: PipelineTarget? {
        guard stopReason != nil else { return nil }
        switch current {
        case .mr, .dev: return Int(iid).map { .request($0) }
        case .devCI: return .branch("dev", sha: shas["dev"])
        case .prd: return promoIID.flatMap(Int.init).map { .request($0) }
        case .prdCI: return .branch(prodBranch, sha: shas[prodBranch])
        case .live: return nil
        }
    }

    var stoppedOnFailedPipeline: Bool {
        guard let reason = stopReason else { return false }
        return ["pipeline failed", "pipeline canceled", "checks failed"].contains(where: reason.contains)
    }

    var stoppedOnManualJob: Bool { stopReason?.contains("needs manual action") ?? false }
}

private func encoded(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? s }

extension GitLab {
    static func pipelineID(_ project: String, _ target: PipelineTarget) async throws -> Int {
        let p = encoded(project)
        switch target {
        case .request(let iid):
            let data = try await Shell.run("glab", ["api", "projects/\(p)/merge_requests/\(iid)"])
            let mr = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            guard let id = (mr?["head_pipeline"] as? [String: Any])?["id"] as? Int else { throw Shell.Failure(message: "!\(iid) has no pipeline") }
            return id
        case .branch(let ref, let sha):
            let data = try await Shell.run("glab", ["api", "projects/\(p)/pipelines?ref=\(encoded(ref))\(sha.map { "&sha=\($0)" } ?? "")&per_page=1"])
            guard let id = ((try JSONSerialization.jsonObject(with: data) as? [[String: Any]])?.first)?["id"] as? Int else {
                throw Shell.Failure(message: "\(ref) has no pipeline")
            }
            return id
        }
    }

    static func retry(_ project: String, _ target: PipelineTarget) async throws {
        let id = try await pipelineID(project, target)
        _ = try await Shell.run("glab", ["api", "-X", "POST", "projects/\(encoded(project))/pipelines/\(id)/retry"])
    }

    static func manualJobs(_ project: String, _ target: PipelineTarget) async throws -> [ManualJob] {
        let id = try await pipelineID(project, target)
        let data = try await Shell.run("glab", ["api", "projects/\(encoded(project))/pipelines/\(id)/jobs?scope%5B%5D=manual&per_page=100"])
        return ((try JSONSerialization.jsonObject(with: data) as? [[String: Any]]) ?? []).compactMap { job in
            guard let id = job["id"] as? Int else { return nil }
            return ManualJob(id: id, name: job["name"] as? String ?? "job \(id)", stage: job["stage"] as? String ?? "")
        }
    }

    static func play(_ project: String, job: Int) async throws {
        _ = try await Shell.run("glab", ["api", "-X", "POST", "projects/\(encoded(project))/jobs/\(job)/play"])
    }
}

extension GitHub {
    /// Re-runs the failed jobs of every failed Actions run on the commit; returns how many runs restarted.
    static func retryFailed(_ project: String, _ target: PipelineTarget) async throws -> Int {
        let repo = String(project.dropFirst("github.com/".count))
        let text = { (data: Data) in String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines) }
        let sha: String
        switch target {
        case .request(let number):
            sha = text(try await Shell.run("gh", ["pr", "view", String(number), "-R", repo, "--json", "headRefOid", "-q", ".headRefOid"]))
        case .branch(let ref, let known):
            if let known { sha = known } else {
                sha = text(try await Shell.run("gh", ["api", "repos/\(repo)/commits/\(encoded(ref))", "-q", ".sha"]))
            }
        }
        let ids = text(try await Shell.run("gh", ["api", "repos/\(repo)/actions/runs?head_sha=\(sha)&per_page=100", "-q",
                                                  ".workflow_runs[] | select(.conclusion == \"failure\" or .conclusion == \"cancelled\" or .conclusion == \"timed_out\") | .id"]))
            .split(separator: "\n").map(String.init)
        guard !ids.isEmpty else {
            throw Shell.Failure(message: "No failed GitHub Actions runs on this commit. A check from another service has to be re-run there.")
        }
        for id in ids { _ = try await Shell.run("gh", ["run", "rerun", id, "--failed", "-R", repo]) }
        return ids.count
    }
}

extension Store {
    func retryPipeline(project: String, target: PipelineTarget) async -> Bool {
        do {
            if project.hasPrefix("github.com/") {
                let n = try await GitHub.retryFailed(project, target)
                notice = "Re-running failed jobs in \(n) workflow run\(n == 1 ? "" : "s")"
            } else {
                try await GitLab.retry(project, target)
                notice = "Retrying the failed jobs"
            }
            return true
        } catch {
            notice = "Couldn't retry: \(error.localizedDescription)"
            return false
        }
    }

    func manualJobs(project: String, target: PipelineTarget) async -> [ManualJob]? {
        do { return try await GitLab.manualJobs(project, target) } catch {
            notice = "Couldn't load manual jobs: \(error.localizedDescription)"
            return nil
        }
    }

    func playJob(project: String, job: Int, name: String) async -> Bool {
        do {
            try await GitLab.play(project, job: job)
            notice = "Started \(name)"
            return true
        } catch {
            notice = "Couldn't start \(name): \(error.localizedDescription)"
            return false
        }
    }

    /// Ships the run's request again. A merged request skips straight to waiting on its branch pipeline.
    func resume(_ run: Run, after delay: TimeInterval = 0) {
        guard let url = run.webURL?.absoluteString, !run.iid.isEmpty else { return }
        let dest = run.route == .full ? run.prodBranch : nil
        // Give the provider a moment to flip the pipeline off failed/manual before the engine reads it.
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { self.ship(url, to: dest) }
    }
}

struct PipelineActions: View {
    @ObservedObject private var store = Store.shared
    let run: Run
    @State private var jobs: [ManualJob]?
    @State private var busy = false
    @State private var confirmJob: ManualJob?

    /// A later run of the same request means this stop was already picked up.
    private var resumed: Bool {
        store.runs.contains { $0.project == run.project && $0.iid == run.iid && $0.started > run.started }
    }

    var body: some View {
        if resumed {
            Text("Picked up again in a newer run.").font(.callout).foregroundStyle(.secondary)
        } else if let target = run.pipelineTarget, run.stoppedOnFailedPipeline || (run.stoppedOnManualJob && !run.isGitHub) {
            VStack(alignment: .leading, spacing: 8) {
                if run.stoppedOnFailedPipeline {
                    Button("Retry Failed Jobs and Carry On") {
                        Task {
                            busy = true
                            if await store.retryPipeline(project: run.project, target: target) { store.resume(run, after: 8) } else { busy = false }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(busy)
                    Text("Re-runs what failed, then Weaver picks this run up where it stopped.")
                        .font(.callout).foregroundStyle(.secondary)
                } else {
                    Text("Waiting on a manual job").font(.headline)
                    if let jobs {
                        if jobs.isEmpty {
                            Text("No manual jobs are waiting any more.").font(.callout).foregroundStyle(.secondary)
                            Button("Carry On") { busy = true; store.resume(run) }.disabled(busy)
                        }
                        ForEach(jobs) { job in
                            HStack {
                                Text(job.name).lineLimit(1)
                                Text(job.stage).foregroundStyle(.secondary).lineLimit(1)
                                Spacer()
                                Button("Play…") { confirmJob = job }.disabled(busy)
                            }
                        }
                    } else {
                        ProgressView().controlSize(.small)
                    }
                }
            }
            .task(id: run.id) {
                if run.stoppedOnManualJob { jobs = await store.manualJobs(project: run.project, target: target) ?? [] }
            }
            .confirmationDialog("Play \(confirmJob?.name ?? "job") in \(run.repo)?",
                                isPresented: Binding(get: { confirmJob != nil }, set: { if !$0 { confirmJob = nil } }),
                                presenting: confirmJob) { job in
                Button("Play and Carry On") {
                    Task {
                        busy = true
                        if await store.playJob(project: run.project, job: job.id, name: job.name) { store.resume(run, after: 8) } else { busy = false }
                    }
                }
            } message: { job in
                Text("Starts \(job.name) on GitLab, then Weaver carries on with this run.")
            }
        }
    }
}

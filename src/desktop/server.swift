import Foundation

// The server the app hosts: where it answers, and how to start one like it.
struct ServerPlan: Decodable {
  let url: String
  let command: [String]  // absolute executable, then its arguments
  let directory: String
  let environment: [String: String]  // on top of the app's own
  let log: String  // stdout and stderr

  var address: URL { URL(string: url)! }
  var port: Int { address.port ?? 80 }
}

enum ServerState: Equatable {
  case starting  // just started, or silent for a moment: it restarts by itself after an update
  case running
  case updating
  case held(String)  // an update is blocked or failed: the previous version runs
  case down
}

// Keeps a server answering while the app runs, whoever started it: one is started when none answers, and again
// when it is gone. It stops with the app. The server restarts by itself after an update: only one that stays
// silent is replaced.
final class ServerHost {
  static let checkEvery = 2.0
  static let checkEveryWhileStarting = 0.5
  static let silence = 6.0  // an update restarts the server in less
  static let startEvery = 10.0
  static let stopWait = 5.0

  let plan: ServerPlan
  var onChange: (ServerState) -> Void = { _ in }
  private(set) var state = ServerState.starting {
    didSet { if state != oldValue { onChange(state) } }
  }
  private var pid: pid_t?  // the server that answered last, or the one just started
  private var lastAnswer: Date?
  private var starts = 0  // since the last answer
  private var startedAt = Date.distantPast
  private var childExit: DispatchSourceProcess?
  private var nextCheck: Timer?
  private var stopped = false
  private let session = URLSession(configuration: .ephemeral)

  init(plan: ServerPlan) {
    self.plan = plan
  }

  func watch() {
    check()
  }

  // Stops the server it watches, and calls `then` once its process is gone, or has had its time.
  func stop(then done: @escaping () -> Void = {}) {
    stopped = true
    nextCheck?.invalidate()
    guard let pid, kill(pid, SIGTERM) == 0 else { return done() }
    let deadline = Date().addingTimeInterval(ServerHost.stopWait)
    let wait = Timer(timeInterval: 0.1, repeats: true) { [weak self] timer in
      guard kill(pid, 0) != 0 || Date() >= deadline else { return }
      timer.invalidate()
      if self?.pid == pid { self?.pid = nil }
      done()
    }
    RunLoop.main.add(wait, forMode: .common)
  }

  private func check() {
    var request = URLRequest(url: plan.address.appendingPathComponent("api/health"))
    request.timeoutInterval = ServerHost.checkEvery
    session.dataTask(with: request) { [weak self] data, _, _ in
      let health = data.flatMap { try? JSONDecoder().decode(Health.self, from: $0) }
      DispatchQueue.main.async { self?.took(health) }
    }.resume()
  }

  private func took(_ health: Health?) {
    guard !stopped else { return }
    if let health { answered(health) } else { missed() }
    let wait = state == .starting ? ServerHost.checkEveryWhileStarting : ServerHost.checkEvery
    nextCheck = Timer.scheduledTimer(withTimeInterval: wait, repeats: false) { [weak self] _ in self?.check() }
  }

  private func answered(_ health: Health) {
    lastAnswer = Date()
    starts = 0
    pid = health.pid
    state = health.state
  }

  // A server that is busy still has its process: it is left alone. Down is one that stays silent, or that had to
  // be started twice.
  private func missed() {
    let gone = pid.map { kill($0, 0) != 0 } ?? true
    let waited = lastAnswer.map { Date().timeIntervalSince($0) >= ServerHost.silence } ?? true
    if gone, waited, sinceStart() >= ServerHost.startEvery { start() }
    let patient = !waited || sinceStart() < ServerHost.startEvery
    state = patient && starts <= 1 ? .starting : .down
  }

  private func sinceStart() -> TimeInterval {
    Date().timeIntervalSince(startedAt)
  }

  private func start() {
    startedAt = Date()
    starts += 1
    guard let child = spawnOnItsOwn(plan) else { return }
    pid = child
    childExit = whenExits(child) { [weak self] in
      if self?.pid == child { self?.pid = nil }
    }
  }
}

// What GET /api/health says of the server.
struct Health: Decodable {
  let pid: pid_t
  let update: Update?  // null when the server does not follow main

  struct Update: Decodable {
    let state: String
    let message: String
  }

  var state: ServerState {
    switch update?.state {
    case "updating": return .updating
    case "blocked": return .held("Update blocked: \(update?.message ?? "")")
    case "failed": return .held("Update failed: \(update?.message ?? "")")
    default: return .running
    }
  }
}

// Starts the server in a session of its own, so it outlives the app that starts again, and as its own responsible
// process: what macOS allows the server and its agents (folders, automation) stays theirs, as when a terminal or
// launchd starts it, instead of being asked again under the name of Stripbay.app at each build of the app.
func spawnOnItsOwn(_ plan: ServerPlan) -> pid_t? {
  var attributes: posix_spawnattr_t?
  posix_spawnattr_init(&attributes)
  defer { posix_spawnattr_destroy(&attributes) }
  posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETSID))
  _ = responsibility_spawnattrs_setdisclaim(&attributes, 1)
  var files: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&files)
  defer { posix_spawn_file_actions_destroy(&files) }
  posix_spawn_file_actions_addopen(&files, 0, "/dev/null", O_RDONLY, 0)
  posix_spawn_file_actions_addopen(&files, 1, plan.log, O_WRONLY | O_CREAT | O_APPEND, 0o644)
  posix_spawn_file_actions_adddup2(&files, 1, 2)
  let environment = ProcessInfo.processInfo.environment.merging(plan.environment) { _, planned in planned }
  let arguments = cStrings(plan.command)
  let variables = cStrings(environment.map { "\($0)=\($1)" })
  defer { (arguments + variables).forEach { free($0) } }
  // The child starts in the folder the app is in: the app goes there for the time of the call.
  let folders = FileManager.default
  let back = folders.currentDirectoryPath
  guard folders.changeCurrentDirectoryPath(plan.directory) else { return report("no folder \(plan.directory)") }
  defer { folders.changeCurrentDirectoryPath(back) }
  var pid: pid_t = 0
  let failure = posix_spawn(&pid, plan.command[0], &files, &attributes, arguments, variables)
  return failure == 0 ? pid : report(String(cString: strerror(failure)))
}

// Runs `then` once the child is over, and takes its exit status off the system.
func whenExits(_ child: pid_t, then: @escaping () -> Void) -> DispatchSourceProcess {
  let source = DispatchSource.makeProcessSource(identifier: child, eventMask: .exit, queue: .main)
  source.setEventHandler {
    var status: Int32 = 0
    waitpid(child, &status, 0)
    source.cancel()
    then()
  }
  source.resume()
  return source
}

@_silgen_name("responsibility_spawnattrs_setdisclaim")
private func responsibility_spawnattrs_setdisclaim(
  _ attributes: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32
) -> Int32

private func cStrings(_ strings: [String]) -> [UnsafeMutablePointer<CChar>?] {
  strings.map { strdup($0) } + [nil]
}

private func report(_ why: String) -> pid_t? {
  FileHandle.standardError.write(Data("Stripbay.app: the server did not start: \(why)\n".utf8))
  return nil
}

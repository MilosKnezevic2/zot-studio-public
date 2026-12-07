// Scripted stand-in for the GitHub CLI, used only by the b2 tests. It never touches the network.
// It reads its behaviour from files next to gh.exe:
//   gh-mode.txt   : "loggedin" (default) or "loggedout"
//   gh-prs.json   : what `gh pr list` prints
//   gh-repos.json : what `gh repo list` prints
//   gh-create.txt : when present, `gh pr create` prints its content and succeeds
//   gh-merge.txt  : when present, `gh pr merge` succeeds
// Every call is appended to gh-calls.log, so a test can prove what was (not) asked for.
using System;
using System.IO;

static class FakeGh {
  static int Main(string[] args) {
    string dir = AppDomain.CurrentDomain.BaseDirectory;
    string line = string.Join(" ", args);
    try { File.AppendAllText(Path.Combine(dir, "gh-calls.log"), line.Replace("\n", "\\n") + "\n"); } catch { }
    string mode = "loggedin";
    try { mode = File.ReadAllText(Path.Combine(dir, "gh-mode.txt")).Trim(); } catch { }
    if (args.Length >= 1 && args[0] == "--version") { Console.WriteLine("gh version 9.9.9 (fake for tests)"); return 0; }
    if (args.Length >= 2 && args[0] == "auth" && args[1] == "status") {
      if (mode == "loggedout") { Console.Error.WriteLine("You are not logged into any GitHub hosts. To log in, run: gh auth login"); return 1; }
      Console.WriteLine("github.com");
      Console.WriteLine("  Logged in to github.com account b2-tester (keyring)");
      Console.WriteLine("  - Active account: true");
      Console.WriteLine("  - Token: gho_************************************");
      return 0;
    }
    if (mode == "loggedout") { Console.Error.WriteLine("To get started with GitHub CLI, please run:  gh auth login"); return 4; }
    if (args.Length >= 2 && args[0] == "pr" && args[1] == "list") { Console.WriteLine(Read(dir, "gh-prs.json", "[]")); return 0; }
    if (args.Length >= 2 && args[0] == "repo" && args[1] == "list") { Console.WriteLine(Read(dir, "gh-repos.json", "[]")); return 0; }
    if (args.Length >= 2 && args[0] == "api") { return 0; }
    if (args.Length >= 2 && args[0] == "pr" && args[1] == "create" && File.Exists(Path.Combine(dir, "gh-create.txt"))) { Console.WriteLine(Read(dir, "gh-create.txt", "")); return 0; }
    if (args.Length >= 2 && args[0] == "pr" && args[1] == "merge" && File.Exists(Path.Combine(dir, "gh-merge.txt"))) { Console.WriteLine("Squashed and merged pull request"); return 0; }
    Console.Error.WriteLine("fake gh: this command is not available in tests: " + line);
    return 1;
  }
  static string Read(string dir, string name, string fallback) {
    try { return File.ReadAllText(Path.Combine(dir, name)); } catch { return fallback; }
  }
}

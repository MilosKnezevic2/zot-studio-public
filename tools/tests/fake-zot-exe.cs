// A scripted zot.exe for the zot update tests: a real Windows program, so locking and renaming behave as they do for zot.
// Its version and behaviour are text appended to the file ("ZSV:<version>:<mode>;"), so one build gives every variant
// (tools/tests/zot-fakes.mjs). Modes: ok, noflag (help without --ext), dead (never starts), deadhere (fails only when it is
// called zot.exe, so it passes the try and fails after the swap), nohelp (help fails), badlive and badsaved (another
// format of the live output or of the saved chat), hang (a chat never ends). With --wait it runs until its input closes.
using System;
using System.IO;
using System.Reflection;
using System.Text;

class FakeZot {
  static int Main(string[] a) {
    string me = Assembly.GetExecutingAssembly().Location;
    string tail;
    using (FileStream f = new FileStream(me, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
      int n = (int)Math.Min(200, f.Length);
      f.Seek(-n, SeekOrigin.End);
      byte[] b = new byte[n];
      f.Read(b, 0, n);
      tail = Encoding.ASCII.GetString(b);
    }
    string[] p = tail.Substring(tail.LastIndexOf("ZSV:") + 4).TrimEnd(';').Split(':');
    string mode = p[1];
    if (mode == "dead") return 3;
    if (mode == "deadhere" && Path.GetFileName(me).ToLower() == "zot.exe") return 3;
    if (mode == "noenv" && Environment.GetEnvironmentVariable("ZS_TEST_SECRET") != null) return 3;
    string arg = a.Length > 0 ? a[0] : "";
    if (arg == "--version") Console.WriteLine("zot " + p[0] + " (test, 2026-12-22T00:00:00Z)");
    else if (arg == "--help") {
      if (mode == "nohelp") return 3;
      foreach (string s in new string[] { "--json", "--show-reasoning", "--session PATH", "--cwd PATH", "--ext PATH", "--tools csv", "--no-session", "--provider", "--model ID", "--list-models-json" })
        if (!(mode == "noflag" && s.StartsWith("--ext"))) Console.WriteLine("  " + s);
    }
    else if (arg == "--json") return Chat(a, mode);
    else if (arg == "--wait") { Console.WriteLine("ready"); Console.In.ReadToEnd(); }
    return 0;
  }

  static string Q(string s) { return "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }
  static string Opt(string[] a, string name) { int i = Array.IndexOf(a, name); return i < 0 ? "" : a[i + 1]; }
  // The test chat of zot-probe.cjs in the format of zot 0.5.0, without asking its server.
  static int Chat(string[] a, string mode) {
    if (mode == "hang") System.Threading.Thread.Sleep(60000);
    string say = Q(Console.In.ReadToEnd()), cwd = Opt(a, "--cwd"), file = Q(File.ReadAllText(Path.Combine(cwd, "notes.txt")).Trim()), done = Q("zot studio probe answer");
    string call = "\"id\":\"c1\",\"name\":\"read\",", args = "{\"path\":\"notes.txt\"}", t = ",\"time\":\"2026-12-22T00:00:00Z\"";
    string end = mode == "badlive" ? "answer_finished" : "assistant_message";
    Console.WriteLine("{\"type\":\"tool_call\"," + call + "\"args\":" + args + "}");
    Console.WriteLine("{\"type\":\"tool_result\",\"id\":\"c1\",\"is_error\":false,\"content\":[{\"type\":\"text\",\"text\":" + file + "}]}");
    Console.WriteLine("{\"type\":\"text_delta\",\"delta\":" + done + "}");
    Console.WriteLine("{\"type\":\"usage\",\"cumulative\":{\"cost_usd\":0}}");
    Console.WriteLine("{\"type\":\"" + end + "\",\"content\":[{\"type\":\"text\",\"text\":" + done + "}]" + t + "}");
    string body = mode == "badsaved" ? "parts" : "content", m = "{\"type\":\"message\",\"message\":{\"role\":";
    File.WriteAllLines(Opt(a, "--session"), new string[] {
      "{\"type\":\"meta\",\"meta\":{\"id\":\"s1\",\"cwd\":" + Q(cwd) + ",\"started\":\"2026-12-22T00:00:00Z\"}}",
      m + "\"user\",\"content\":[{\"text\":" + say + "}]" + t + "}}",
      m + "\"assistant\",\"content\":[{" + call + "\"arguments\":" + args + "}]" + t + "}}",
      m + "\"tool\",\"content\":[{\"call_id\":\"c1\",\"content\":[{\"text\":" + file + "}],\"is_error\":false}]" + t + "}}",
      m + "\"assistant\",\"" + body + "\":[{\"text\":" + done + "}]" + t + "}}" });
    return 0;
  }
}

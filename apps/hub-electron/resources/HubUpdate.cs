// Runs from the per-attempt directory so the installer can replace all Hub files.
// No shell, console or resident service is required for normal updates.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class HubUpdate
{
    static readonly string Attempt = AppDomain.CurrentDomain.BaseDirectory;
    static string logPath;
    static string app;

    static string Marker(string name) { return Path.Combine(Attempt, name); }

    static void Log(string message)
    {
        string line = DateTime.UtcNow.ToString("o") + " " + message + Environment.NewLine;
        foreach (string file in new[] { Marker("startup.log"), logPath })
        {
            try { File.AppendAllText(file, line); }
            catch (IOException) { } // Another writer may briefly hold the log.
            catch (UnauthorizedAccessException) { }
        }
    }

    static bool Running()
    {
        foreach (Process p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(app)))
        {
            using (p)
            {
                try
                {
                    if (String.Equals(p.MainModule.FileName, app, StringComparison.OrdinalIgnoreCase)) return true;
                }
                catch (InvalidOperationException) { } // Already exited.
                catch (System.ComponentModel.Win32Exception) { if (!p.HasExited) return true; }
            }
        }
        return false;
    }

    static string Decision()
    {
        try { return File.ReadAllText(Marker("decision")); }
        catch (IOException) { return ""; } // Not present or still being written.
    }

    static void WaitForApproval()
    {
        File.WriteAllText(Marker("ready"), "ready");
        Log("Helper ready; waiting for authorization.");
        var clock = Stopwatch.StartNew();
        string decision;
        while ((decision = Decision()) == "" && clock.ElapsedMilliseconds < 30000) Thread.Sleep(100);
        if (decision != "go") throw new Exception("Update handoff was cancelled or not authorized.");
        File.WriteAllText(Marker("accepted"), "accepted");
        Log("Shutdown authorized; waiting for Hub to exit.");
    }

    static void ConfirmWindow(string version)
    {
        string receipt = Marker("started-version");
        bool launched = false;
        var clock = Stopwatch.StartNew();
        while (!File.Exists(receipt))
        {
            if (clock.ElapsedMilliseconds >= 180000)
                throw new Exception("Could not confirm that Hub " + version + " opened. Check the Hub window or reopen it from the Start menu.");
            if (!launched && clock.ElapsedMilliseconds >= 4000 && !Running() && !File.Exists(receipt))
            {
                Log("No automatic restart. Opening the installed Hub...");
                Process.Start(app);
                launched = true;
            }
            Thread.Sleep(100);
        }
        string actual = File.ReadAllText(receipt).Trim();
        if (actual != version) throw new Exception("Update " + version + " was not applied. Hub reopened on " + actual + ".");
        Log("Confirmed Hub " + actual + " opened.");
    }

    static int Main(string[] args)
    {
        if (args.Length < 5) return 2;
        logPath = args[0];
        app = args[2];
        bool authorized = false, canReopen = false, showFailure = false;
        try
        {
            Log("Windows helper started, PID " + Process.GetCurrentProcess().Id);
            WaitForApproval();
            authorized = true;
            var clock = Stopwatch.StartNew();
            Process parent = null;
            try { parent = Process.GetProcessById(Int32.Parse(args[1])); }
            catch (ArgumentException) { } // Hub may already have closed.
            using (parent)
                if (parent != null && !parent.WaitForExit(120000)) throw new Exception("Hub did not exit in time.");
            while (Running())
            {
                if (clock.ElapsedMilliseconds >= 120000) throw new Exception("Hub processes are still running.");
                Thread.Sleep(100);
            }
            // An acknowledgement arriving after the launcher's timeout must never install later.
            if (Decision() != "go") { authorized = false; throw new Exception("Update cancelled before shutdown."); }
            canReopen = true;
            Log("Hub exited. Starting the update installer...");
            var start = new ProcessStartInfo(args[4], String.Join(" ", args, 5, args.Length - 5));
            // Only the existing manual recovery batch uses the Windows shell.
            start.UseShellExecute = Path.GetExtension(args[4]).Equals(".cmd", StringComparison.OrdinalIgnoreCase);
            using (var installer = Process.Start(start))
            {
                canReopen = false;
                Log("Installer process: " + installer.Id);
                if (!installer.WaitForExit(300000))
                {
                    showFailure = true;
                    throw new Exception("Setup is still running. Finish or close the installer before reopening Hub.");
                }
                canReopen = true;
                if (installer.ExitCode != 0) throw new Exception("Installer failed with exit code " + installer.ExitCode + ".");
            }
            if (args[3] != "-")
            {
                canReopen = false;
                showFailure = true;
                ConfirmWindow(args[3]);
            }
            Log("Update installer completed successfully.");
            return 0;
        }
        catch (Exception error)
        {
            Log("Update failed: " + error.Message);
            if (!authorized) return 1;
            try
            {
                string report = new JavaScriptSerializer().Serialize(new { message = error.Message, occurredAt = DateTime.UtcNow.ToString("o") });
                File.WriteAllText(Path.Combine(Path.GetDirectoryName(logPath), "last-update-error.json"), report);
            }
            catch (Exception e) { Log("Could not persist update failure: " + e.Message); }
            try
            {
                if (canReopen && !Running())
                {
                    Log("Reopening Hub after update failure...");
                    Process.Start(app);
                }
            }
            catch (Exception e) { Log(e.Message); showFailure = true; }
            if (showFailure && Environment.UserInteractive && !File.Exists(Marker("started-version")))
                MessageBox.Show(error.Message, "Gaurav POS Hub update", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}

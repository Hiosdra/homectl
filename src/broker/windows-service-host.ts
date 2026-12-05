// Native Windows Service host (C#, compiled with the built-in .NET Framework
// 4.x csc.exe during `home-ctl daemon install`). Windows SCM requires the
// registered service binary to call StartServiceCtrlDispatcher; this small
// ServiceBase wrapper handles SCM lifecycle, runs the homectl broker as
// NT SERVICE\homectl with HOME/USERPROFILE pointed at the ACL'd state folder,
// logs stdout/stderr to state\service.log, and cleans up endpoint.json on stop.
import { join } from "node:path";
import { WINDOWS_UPDATE_EXIT } from "./windows-service-update";

export const WINDOWS_SERVICE_NAME = "homectl";
export const WINDOWS_SERVICE_ACCOUNT = `NT SERVICE\\${WINDOWS_SERVICE_NAME}`;
export const WINDOWS_SERVICE_DISPLAY = "homectl broker";
export const WINDOWS_SERVICE_DESCRIPTION =
  "homectl broker (agent access and approvals)";
export const DEFAULT_WINDOWS_PANEL_ORIGIN = "http://127.0.0.1:7451";

export function windowsCscPath(
  systemRoot = process.env.SystemRoot ?? "C:\\Windows",
): string {
  return join(
    systemRoot,
    "Microsoft.NET",
    "Framework64",
    "v4.0.30319",
    "csc.exe",
  );
}

export interface WindowsServiceConfig {
  executable: string;
  args: string[];
  state: string;
  endpoint: string;
  panelOrigin?: string;
  log: string;
  updates?: boolean;
}

export function serializeWindowsServiceConfig(
  config: WindowsServiceConfig,
): string {
  const lines = [
    `executable=${config.executable}`,
    ...config.args.map((arg) => `arg=${arg}`),
    `state=${config.state}`,
    `endpoint=${config.endpoint}`,
    ...(config.panelOrigin ? [`panelOrigin=${config.panelOrigin}`] : []),
    ...(config.updates ? ["updates=1"] : []),
    `log=${config.log}`,
  ];
  return `${lines.join("\r\n")}\r\n`;
}

export const WINDOWS_SERVICE_HOST_CS = `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace HomectlServiceHost
{
    public sealed class HomectlService : ServiceBase
    {
        private Process _child;
        private readonly object _logLock = new object();
        private readonly object _childLock = new object();
        private volatile bool _stopping;
        private string _logPath;
        private string _endpointPath;
        private string _executable;
        private string _stateDir;
        private string _panelOrigin;
        private List<string> _args;
        private string _updateRoot;
        private string _generation;

        public HomectlService()
        {
            ServiceName = "${WINDOWS_SERVICE_NAME}";
            CanStop = true;
            CanShutdown = true;
            AutoLog = true;
        }

        protected override void OnStart(string[] args)
        {
            _stopping = false;
            var configPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "service.conf");
            if (!File.Exists(configPath))
                throw new FileNotFoundException("Missing service.conf", configPath);

            bool updates = false;
            _args = new List<string>();

            foreach (var rawLine in File.ReadAllLines(configPath, Encoding.UTF8))
            {
                var line = rawLine.Trim();
                if (line.Length == 0 || line.StartsWith("#")) continue;
                var idx = line.IndexOf('=');
                if (idx <= 0) continue;
                var key = line.Substring(0, idx).Trim();
                var value = line.Substring(idx + 1).Trim();
                if (key == "executable") _executable = value;
                else if (key == "arg") _args.Add(value);
                else if (key == "state") _stateDir = value;
                else if (key == "endpoint") _endpointPath = value;
                else if (key == "panelOrigin") _panelOrigin = value;
                else if (key == "updates") updates = value == "1";
                else if (key == "log") _logPath = value;
            }

            if (string.IsNullOrEmpty(_executable) || string.IsNullOrEmpty(_stateDir))
                throw new InvalidOperationException("service.conf must specify executable and state");
            if (updates)
            {
                _generation = Hash(_executable);
                _updateRoot = Path.Combine(_stateDir, "service-updates", _generation);
                Directory.CreateDirectory(_updateRoot);
            }
            new Thread(Supervise) { IsBackground = true }.Start();
        }

        private Process StartBroker(string executable)
        {
            string ready = _updateRoot == null ? null : "ready-" + Guid.NewGuid().ToString("N");
            var psi = new ProcessStartInfo
            {
                FileName = executable,
                Arguments = JoinArguments(_args),
                WorkingDirectory = _stateDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            psi.EnvironmentVariables["HOME"] = _stateDir;
            psi.EnvironmentVariables["USERPROFILE"] = _stateDir;
            if (!string.IsNullOrEmpty(_panelOrigin))
                psi.EnvironmentVariables["HOMECTL_PANEL_ORIGIN"] = _panelOrigin;
            if (ready != null)
            {
                psi.EnvironmentVariables["HOMECTL_WINDOWS_UPDATE_GENERATION"] = _generation;
                psi.EnvironmentVariables["HOMECTL_WINDOWS_UPDATE_READY"] = ready;
            }

            var child = new Process { StartInfo = psi };
            child.OutputDataReceived += (s, e) => { if (e.Data != null) WriteLog("OUT", e.Data); };
            child.ErrorDataReceived += (s, e) => { if (e.Data != null) WriteLog("ERR", e.Data); };
            try
            {
                lock (_childLock)
                {
                    if (_stopping) { child.Dispose(); return null; }
                    if (!child.Start()) throw new InvalidOperationException("Failed to start broker");
                    _child = child;
                    child.BeginOutputReadLine();
                    child.BeginErrorReadLine();
                }
                WriteLog("SVC", "Started homectl broker pid=" + child.Id);
                if (ready == null) return child;
                var path = Path.Combine(_updateRoot, ready);
                try
                {
                    var elapsed = Stopwatch.StartNew();
                    while (!_stopping && elapsed.ElapsedMilliseconds < 45000 && !child.WaitForExit(100))
                    {
                        if (!File.Exists(path)) continue;
                        WriteLog("SVC", "Broker ready pid=" + child.Id);
                        return child;
                    }
                    throw new InvalidOperationException("Broker did not report readiness");
                }
                finally { try { File.Delete(path); } catch { } }
            }
            catch (Exception ex)
            {
                WriteLog("SVC", "Failed to start broker: " + ex.Message);
                ReleaseChild(child, true);
                return null;
            }
        }

        private void Supervise()
        {
            try
            {
                var active = ReadUpdate("active");
                string executable = active == null ? _executable : active.Executable;
                var child = StartBroker(executable);
                if (child == null && active != null && !_stopping)
                {
                    WriteLog("SVC", "Active update failed to start; using the administrator-installed broker");
                    executable = _executable;
                    child = StartBroker(executable);
                }
                while (child != null)
                {
                    child.WaitForExit();
                    var code = child.ExitCode;
                    ReleaseChild(child, false);
                    if (_stopping) return;
                    if (_updateRoot == null || code != ${WINDOWS_UPDATE_EXIT})
                    {
                        WriteLog("SVC", "Broker process exited unexpectedly with code " + code);
                        ExitCode = code != 0 ? code : 1;
                        break;
                    }
                    var next = TakePendingUpdate();
                    child = next == null ? null : StartBroker(next.Executable);
                    if (child != null)
                    {
                        try
                        {
                            CommitUpdate(next);
                            executable = next.Executable;
                            WriteLog("SVC", "Activated signed broker update " + next.Slot);
                            continue;
                        }
                        catch (Exception ex)
                        {
                            WriteLog("SVC", "Could not commit update: " + ex.Message);
                            ReleaseChild(child, true);
                        }
                    }
                    WriteLog("SVC", "Update not activated; starting the previous broker");
                    child = StartBroker(executable);
                }
            }
            catch (Exception ex) { WriteLog("SVC", "Broker supervision error: " + ex.Message); }
            if (!_stopping)
            {
                if (ExitCode == 0) ExitCode = 1;
                Stop();
            }
        }

        private sealed class UpdateSlot
        {
            public string Slot, Digest, Executable;
        }

        private UpdateSlot ReadUpdate(string name)
        {
            if (_updateRoot == null) return null;
            try
            {
                var marker = new FileInfo(Path.Combine(_updateRoot, name));
                if (!marker.Exists || marker.Length > 256) return null;
                var fields = File.ReadAllLines(marker.FullName);
                if (fields.Length != 2 ||
                    !Regex.IsMatch(fields[0], "^[0-9]{1,6}([.][0-9]{1,6}){2}-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$") ||
                    !Regex.IsMatch(fields[1], "^[0-9a-f]{64}$")) return null;
                var exe = Path.Combine(_updateRoot, "versions", fields[0], "home-ctl.exe");
                if (Hash(exe) != fields[1]) return null;
                return new UpdateSlot { Slot = fields[0], Digest = fields[1], Executable = exe };
            }
            catch (Exception ex)
            {
                WriteLog("SVC", "Could not read " + name + " update: " + ex.Message);
                return null;
            }
        }

        private UpdateSlot TakePendingUpdate()
        {
            var next = ReadUpdate("pending");
            try { File.Delete(Path.Combine(_updateRoot, "pending")); }
            catch (Exception ex)
            {
                WriteLog("SVC", "Could not consume update request: " + ex.Message);
                return null;
            }
            return next;
        }

        private void CommitUpdate(UpdateSlot update)
        {
            var active = Path.Combine(_updateRoot, "active");
            var temp = active + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllLines(temp, new [] { update.Slot, update.Digest });
                if (File.Exists(active)) File.Replace(temp, active, null);
                else File.Move(temp, active);
            }
            finally { try { File.Delete(temp); } catch { } }
        }

        private static string Hash(string path)
        {
            using (var stream = File.OpenRead(path))
            using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
        }

        private void ReleaseChild(Process child, bool kill)
        {
            lock (_childLock)
            {
                if (_child == child) _child = null;
                try
                {
                    if (kill && !child.HasExited)
                    {
                        child.Kill();
                        child.WaitForExit(5000);
                    }
                }
                catch { }
                finally { child.Dispose(); }
            }
        }

        protected override void OnStop()
        {
            ShutdownChild();
        }

        protected override void OnShutdown()
        {
            ShutdownChild();
        }

        private void ShutdownChild()
        {
            _stopping = true;
            lock (_childLock)
            {
                try
                {
                    if (_child != null && !_child.HasExited)
                    {
                        _child.Kill();
                        _child.WaitForExit(5000);
                    }
                }
                catch (Exception ex)
                {
                    WriteLog("SVC", "Stop error: " + ex.Message);
                }
            }
            if (!string.IsNullOrEmpty(_endpointPath))
            {
                try
                {
                    if (File.Exists(_endpointPath)) File.Delete(_endpointPath);
                }
                catch { }
            }
            WriteLog("SVC", "Stopped homectl broker");
        }

        private void WriteLog(string stream, string message)
        {
            if (string.IsNullOrEmpty(_logPath)) return;
            try
            {
                lock (_logLock)
                {
                    var line = DateTime.UtcNow.ToString("o") + " [" + stream + "] " + message + Environment.NewLine;
                    File.AppendAllText(_logPath, line, Encoding.UTF8);
                }
            }
            catch { }
        }

        private static string JoinArguments(List<string> args)
        {
            var sb = new StringBuilder();
            for (var i = 0; i < args.Count; i++)
            {
                if (i > 0) sb.Append(' ');
                sb.Append(QuoteArgument(args[i]));
            }
            return sb.ToString();
        }

        private static string QuoteArgument(string arg)
        {
            if (arg.Length == 0) return "\\"\\"";
            var needsQuote = false;
            for (var i = 0; i < arg.Length; i++)
            {
                if (arg[i] == ' ' || arg[i] == '\\t' || arg[i] == '"') { needsQuote = true; break; }
            }
            if (!needsQuote) return arg;
            var sb = new StringBuilder();
            sb.Append('"');
            var backslashes = 0;
            foreach (var ch in arg)
            {
                if (ch == '\\\\') { backslashes++; }
                else if (ch == '"') { sb.Append('\\\\', backslashes * 2 + 1); sb.Append('"'); backslashes = 0; }
                else { if (backslashes > 0) { sb.Append('\\\\', backslashes); backslashes = 0; } sb.Append(ch); }
            }
            if (backslashes > 0) sb.Append('\\\\', backslashes * 2);
            sb.Append('"');
            return sb.ToString();
        }

        public static void Main()
        {
            ServiceBase.Run(new HomectlService());
        }
    }
}
`;

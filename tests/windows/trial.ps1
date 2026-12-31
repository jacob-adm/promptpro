# Installs the built PromptPro on this Windows desktop, starts it, and inserts a prompt into Notepad, Edge and a
# terminal through the Command Deck, opened with its real hotkey. What arrived is read from each program, not
# from PromptPro. Every step is reported, also after one fails; the script ends with an error if any did.
# It installs a program and types into windows: run it only on a throwaway machine.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'This script is only for a throwaway GitHub machine.' }
$out = Join-Path (Get-Location) 'windows-trial'
New-Item -ItemType Directory -Force $out | Out-Null
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr n, StringBuilder s);
  // The text in Notepad's own text box (WM_GETTEXT), or null when it has none.
  public static string EditText(IntPtr parent) {
    var edit = FindWindowEx(parent, IntPtr.Zero, "Edit", null);
    if (edit == IntPtr.Zero) return null;
    var s = new StringBuilder(4096); SendMessage(edit, 0x000D, (IntPtr)4096, s); return s.ToString();
  }
  public static string Title(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  public static IntPtr Find(string part) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, p) => { if (IsWindowVisible(h) && Title(h).Contains(part)) { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct GuiInfo { public int Size, Flags; public IntPtr Active, Focus, Capture, Menu, Move, Caret; public Rect Area; }
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiInfo info);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint process);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  // What could keep a shortcut from working: keys that Windows takes for pressed, windows in a menu (flags 4, 8 and 16),
  // and a window that answers nothing within a second.
  public static string State(params IntPtr[] windows) {
    var s = new StringBuilder("keys down:");
    foreach (var k in new[] { 0x10, 0x11, 0x12, 0xA4, 0xA5, 0x5B, 0x20 }) if ((GetAsyncKeyState(k) & 0x8000) != 0) s.Append(" " + k.ToString("X"));
    foreach (var w in windows) {
      uint process; var info = new GuiInfo(); info.Size = Marshal.SizeOf(info);
      GetGUIThreadInfo(GetWindowThreadProcessId(w, out process), ref info);
      IntPtr none; bool answers = SendMessageTimeout(w, 0, IntPtr.Zero, IntPtr.Zero, 2, 1000, out none) != IntPtr.Zero;
      s.Append("; '" + Title(w) + "' " + (answers ? "answers" : "DOES NOT ANSWER") + ", flags " + info.Flags + " menu owner " + info.Menu + " active '" + Title(info.Active) + "'");
    }
    return s.ToString();
  }
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
  // Clicks the window's title bar, as a person does to go to it. First puts it above the others without making it the
  // active one (topmost, no size, no move, no activate): PromptPro's window covers this small screen.
  public static void ClickTitle(IntPtr h) {
    SetWindowPos(h, (IntPtr)(-1), 0, 0, 0, 0, 0x13); System.Threading.Thread.Sleep(100);
    Rect r; GetWindowRect(h, out r); SetCursorPos(r.L + 200, r.T + 15); System.Threading.Thread.Sleep(50);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(30); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
  }
  // Notes every 5 ms, in the background, whether the window named `part` is shown and which window is in front.
  static volatile bool watching; static System.Threading.Thread watcher; static List<string> seen;
  public static void Watch(string part) {
    seen = new List<string>(); watching = true;
    watcher = new System.Threading.Thread(() => {
      var clock = System.Diagnostics.Stopwatch.StartNew(); string last = "";
      while (watching) {
        string now = (Find(part) != IntPtr.Zero ? "shown" : "hidden") + ", in front: '" + Title(GetForegroundWindow()) + "'";
        if (now != last) { seen.Add(clock.ElapsedMilliseconds + " ms " + now); last = now; }
        System.Threading.Thread.Sleep(5);
      }
    });
    watcher.Start();
  }
  public static string Watched() { watching = false; watcher.Join(); return string.Join("; ", seen); }
  // Presses the keys in order and lets them go in reverse, as a person does with a shortcut.
  public static void Chord(params byte[] keys) {
    foreach (var k in keys) { keybd_event(k, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(30); }
    Array.Reverse(keys);
    foreach (var k in keys) { keybd_event(k, 0, 2, UIntPtr.Zero); System.Threading.Thread.Sleep(30); }
  }
}
'@
$results = [System.Collections.Generic.List[object]]::new()
$shot = 0
function Picture($name) {
  $script:shot++
  $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bmp = [System.Drawing.Bitmap]::new($b.Width, $b.Height)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save((Join-Path $out ('{0:d2}-{1}.png' -f $script:shot, $name)))
  $g.Dispose(); $bmp.Dispose()
}
function WaitFor([scriptblock]$check, $what, $seconds = 20) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { $v = & $check; if ($v) { return $v }; Start-Sleep -Milliseconds 200 }
  throw "timed out waiting for $what; in front: '$([Win]::Title([Win]::GetForegroundWindow()))'"
}
function Step($name, [scriptblock]$body) {
  try { $note = & $body; $ok = $true } catch { $note = $_.Exception.Message; $ok = $false }
  $results.Add([pscustomobject]@{ Step = $name; Result = if ($ok) { 'passed' } else { 'FAILED' }; Note = "$note" })
  Write-Host "$(if ($ok) { 'passed' } else { 'FAILED' })  $name  $note"
  try { Picture ($name -replace '[^A-Za-z0-9]+', '-') } catch { Write-Host "no screenshot: $($_.Exception.Message)" }
}
function ClickOn($part) {
  $h = WaitFor { $h = [Win]::Find($part); if ($h -ne [IntPtr]::Zero) { $h } } "a window named $part" 40
  [Win]::ClickTitle($h)
  WaitFor { [Win]::GetForegroundWindow() -eq $h } "$part to come to the front after a click" 5 | Out-Null
}
function StartAgain {
  Stop-Process -Id $script:running.Id -Force; Start-Sleep -Seconds 2
  $script:running = Start-Process $script:app -PassThru
  WaitFor { [Win]::Find('PromptPro') -ne [IntPtr]::Zero } 'the main window' 60 | Out-Null
  Start-Sleep -Seconds 5
}
function BringForward($part) {
  $h = WaitFor { $h = [Win]::Find($part); if ($h -ne [IntPtr]::Zero) { $h } } "a window named $part" 40
  # Windows lets a program change the window in front only after a key press. Not when it is there already: Alt would open its menu.
  WaitFor {
    if ([Win]::GetForegroundWindow() -ne $h) { [Win]::Chord(0x12); [void][Win]::SetForegroundWindow($h); Start-Sleep -Milliseconds 300 }
    [Win]::GetForegroundWindow() -eq $h
  } "$part to come to the front" | Out-Null
  return $h
}
$deck = 'PromptPro Command Deck'
$text = "Windows trial: caf$([char]0xE9) $([char]0x2192) 42"
# Opens the Deck over the program in front, finds the prompt and inserts it. Shift+Enter types instead of pasting.
function Insert([switch]$Type) {
  if ([Win]::Find($deck) -ne [IntPtr]::Zero) { throw 'the Command Deck was still open from before' }
  $before = [Win]::GetForegroundWindow()
  [Win]::Chord(0x11, 0x10, 0x20)
  try { WaitFor { [Win]::Find($deck) -ne [IntPtr]::Zero } 'the Command Deck after its hotkey' 5 | Out-Null }
  catch {
    $state = [Win]::State([Win]::Find('PromptPro'), $before)
    [Win]::Chord(0x11, 0x10, 0x20); Start-Sleep -Seconds 1
    $again = [Win]::Find($deck) -ne [IntPtr]::Zero
    throw "$($_.Exception.Message); $state; pressed again: $(if ($again) { 'opened' } else { 'nothing' })"
  }
  WaitFor { [Win]::Title([Win]::GetForegroundWindow()) -eq $deck } 'the Command Deck to get the keyboard' | Out-Null
  Start-Sleep -Seconds 2
  if ([Win]::Title([Win]::GetForegroundWindow()) -ne $deck) { throw 'the Command Deck went away before anything was typed' }
  [System.Windows.Forms.SendKeys]::SendWait('Windows trial')
  Start-Sleep -Seconds 1
  Picture 'deck'
  if ($Type) { [Win]::Chord(0x10, 0x0D) } else { [Win]::Chord(0x0D) }
  WaitFor { [Win]::Find($deck) -eq [IntPtr]::Zero } 'the Command Deck to close' | Out-Null
  WaitFor { [Win]::GetForegroundWindow() -eq $before } 'the program to come back to the front' 5 | Out-Null
  Start-Sleep -Seconds 2
}
function Same($got) { if ($got -cne $text) { throw "arrived: '$got'" }; "arrived exactly: '$got'" }
function NotepadText($h) {
  $got = [Win]::EditText($h)
  if ($null -eq $got) { throw 'no text box in Notepad' }
  $got
}

Step 'Install' {
  $setup = (Get-ChildItem ../installer/nsis/*-setup.exe | Sort-Object LastWriteTime | Select-Object -Last 1).FullName
  $p = Start-Process $setup -ArgumentList '/S' -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "the installer ended with $($p.ExitCode)" }
  $script:app = (Get-ChildItem "$env:LOCALAPPDATA\PromptPro", "$env:ProgramFiles\PromptPro" -Filter 'PromptPro.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
  if (-not $script:app) { throw 'PromptPro.exe was not installed' }
  $programs = Get-ChildItem (Split-Path $script:app) -Filter *.exe
  foreach ($p in $programs) {
    if ([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($p.FullName)) -match '(?i)vertdll\.dll') { throw "$($p.Name) needs vertdll.dll and does not start" }
  }
  $programs.Name -join ', '
}
$library = "$env:APPDATA\com.promptpro.dev\promptpro.db"
Step 'Start' {
  $script:running = Start-Process $script:app -PassThru
  WaitFor { Test-Path $library } 'the library' 60 | Out-Null
  WaitFor { [Win]::Find('PromptPro') -ne [IntPtr]::Zero } 'the main window' 60 | Out-Null
  Start-Sleep -Seconds 5
  if ($script:running.HasExited) { throw "PromptPro ended with $($script:running.ExitCode)" }
  'it runs and shows its window'
}
Step 'Command line adds the prompt' {
  $file = Join-Path $env:RUNNER_TEMP 'prompt.txt'
  [IO.File]::WriteAllText($file, $text)
  $cli = Join-Path (Split-Path $script:app) 'promptpro-cli.exe'
  $said = & $cli add $file 2>&1
  if ($LASTEXITCODE -ne 0) { throw "$said" }
  (& $cli --version) -join ' '
}
Step 'Browser helper is registered and starts' {
  $key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.promptpro.host'
  $manifest = (Get-Item $key).GetValue('')
  $path = (Get-Content $manifest -Raw | ConvertFrom-Json).path
  if (-not (Test-Path $path)) { throw "the helper is not at $path" }
  # Without a request it ends at once, and well.
  cmd /c "`"$path`" < nul"
  if ($LASTEXITCODE -ne 0) { throw ('the helper ended with 0x{0:X8}' -f $LASTEXITCODE) }
  'registered for Chrome, and it starts'
}
# Opens the Deck for the first time after a fresh start and watches it for three seconds without touching anything.
Start-Process notepad
foreach ($round in 1..3) {
  Step "The Deck stays open until another program is in front, start $round" {
    if ($round -gt 1) { StartAgain }
    ClickOn 'Notepad'
    [Win]::Chord(0x11, 0x10, 0x20)
    $clock = [Diagnostics.Stopwatch]::StartNew(); $seen = @(); $last = ''
    while ($clock.ElapsedMilliseconds -lt 3000) {
      $now = "$(if ([Win]::Find($deck) -ne [IntPtr]::Zero) { 'shown' } else { 'hidden' }), in front: '$([Win]::Title([Win]::GetForegroundWindow()))'"
      if ($now -ne $last) { $seen += "$($clock.ElapsedMilliseconds) ms $now"; $last = $now }
      Start-Sleep -Milliseconds 10
    }
    $stayed = [Win]::Title([Win]::GetForegroundWindow()) -eq $deck
    Picture "first-open-$round"
    if (-not $stayed) { throw ($seen -join '; ') }
    # Going to another program puts the Deck away.
    ClickOn 'Notepad'
    WaitFor { [Win]::Find($deck) -eq [IntPtr]::Zero } 'the Command Deck to go away after Notepad came to the front' 5 | Out-Null
    $seen -join '; '
  }
}
# Opens the Deck, leaves it in one of the ways a person can, and opens it again: does the shortcut still work?
foreach ($way in 'Escape', 'a click', 'Alt+Tab', 'an Alt tap and a switch', 'Escape, then an Alt tap in the main window') {
  Step "The shortcut still works after leaving the Deck with $way" {
    ClickOn 'Notepad'
    $lines = @(); $bad = 0
    foreach ($n in 1..4) {
      [Win]::Watch($deck)
      [Win]::Chord(0x11, 0x10, 0x20)
      Start-Sleep -Milliseconds 1000
      $open = [Win]::Title([Win]::GetForegroundWindow()) -eq $deck
      if (-not $open) { $bad++; $lines += "$n state: $([Win]::State([Win]::Find('PromptPro'), [Win]::Find('Notepad')))" }
      else {
        switch ($way) {
          'Escape' { [Win]::Chord(0x1B) }
          'a click' { ClickOn 'Notepad' }
          'Alt+Tab' { [Win]::Chord(0x12, 0x09) }
          'an Alt tap and a switch' { BringForward 'Notepad' | Out-Null }
          default {
            [Win]::Chord(0x1B); Start-Sleep -Milliseconds 300
            BringForward 'PromptPro' | Out-Null
            [Win]::Chord(0x12); Start-Sleep -Milliseconds 300
            ClickOn 'Notepad'
          }
        }
      }
      Start-Sleep -Milliseconds 700
      if ([Win]::Find($deck) -ne [IntPtr]::Zero) { $bad++; $lines += "${n}: did not go away" }
      $lines += "$n $(if ($open) { 'open' } else { 'NOT OPEN' }): $([Win]::Watched())"
    }
    @("== $way") + $lines | Add-Content (Join-Path $out 'opens.txt') -Encoding utf8
    if ($bad) { Picture 'shortcut-dead'; StartAgain; throw "$bad faults in 4 openings; see opens.txt" }
    '4 of 4'
  }
}
Step 'Paste into Notepad' {
  ClickOn 'Notepad'
  $h = [Win]::Find('Notepad')
  Insert
  Same (NotepadText $h)
}
Step 'Type into Notepad' {
  Get-Process notepad | Stop-Process -Force; Start-Sleep -Seconds 1
  Start-Process notepad
  $h = BringForward 'Notepad'
  Insert -Type
  Same (NotepadText $h)
}
Step 'Paste into Edge' {
  $page = Join-Path $env:RUNNER_TEMP 'box.html'
  [IO.File]::WriteAllText($page, '<!doctype html><meta charset="utf-8"><title>box:</title><textarea id="t" autofocus rows="8" cols="60"></textarea><script>t.oninput = () => { document.title = "box:" + t.value + ":end" }; t.focus()</script>')
  $edge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe').'(default)'
  Start-Process $edge -ArgumentList '--no-first-run', "--user-data-dir=$env:RUNNER_TEMP\edge", ('file:///' + $page.Replace('\', '/'))
  $h = BringForward 'box:'
  Start-Sleep -Seconds 3
  Insert
  $title = [Win]::Title($h)
  if ($title -notmatch '(?s)^box:(.*):end') { throw "nothing arrived; the window is named '$title'" }
  Same $Matches[1]
}
Step 'Paste into a terminal' {
  $got = Join-Path $env:RUNNER_TEMP 'terminal.txt'
  $code = "`$Host.UI.RawUI.WindowTitle = 'trial terminal'; `$x = Read-Host 'text'; [IO.File]::WriteAllText('$got', `$x)"
  Start-Process conhost.exe -ArgumentList 'powershell.exe', '-NoProfile', '-EncodedCommand', ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($code)))
  BringForward 'trial terminal' | Out-Null
  Start-Sleep -Seconds 1
  Insert
  Picture 'terminal-before-enter'
  if (Test-Path $got) { throw 'the terminal got an Enter that nobody pressed' }
  [Win]::Chord(0x0D)
  WaitFor { Test-Path $got } 'the terminal to take the line' | Out-Null
  Start-Sleep -Milliseconds 500
  Same ([IO.File]::ReadAllText($got))
}
Step 'Still running' {
  if ($script:running.HasExited) { throw "PromptPro ended with $($script:running.ExitCode)" }
  'PromptPro is still running'
}

$windows = (Get-CimInstance Win32_OperatingSystem).Caption
$table = @("PromptPro $((Get-Content package.json -Raw | ConvertFrom-Json).version) on $windows", '', '| Step | Result | Note |', '| --- | --- | --- |') +
  ($results | ForEach-Object { "| $($_.Step) | $($_.Result) | $($_.Note -replace '\|', '/' -replace '\r?\n', ' ') |" })
$table | Set-Content (Join-Path $out 'result.md') -Encoding utf8
$table | Add-Content $env:GITHUB_STEP_SUMMARY -Encoding utf8
if ($results | Where-Object Result -eq 'FAILED') { exit 1 }

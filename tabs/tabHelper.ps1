# tabHelper.ps1 - long-running UI Automation worker for the kitty's tab mischief.
#
# Reads one JSON command per line on stdin and answers one JSON line on stdout:
#   {"id":1,"cmd":"tabs","hwnd":"123456"}                       -> tab list of that window
#   {"id":2,"cmd":"select","hwnd":"..","name":"..","x":..,"y":..} -> switch to that tab
#   {"id":3,"cmd":"close", "hwnd":"..","name":"..","x":..,"y":..} -> press the tab's close button
#   {"id":4,"cmd":"move",  "dir":1}                             -> move the active tab (Ctrl+Shift+PgUp/PgDn)
#   {"id":5,"cmd":"cycle", "n":-2}                              -> switch tabs by keyboard (Ctrl+PgUp/PgDn)
#
# Before a move the tab is switched to with "cycle", not "select": a UIA Select leaves
# Chromium's keyboard focus in the tab strip, where Ctrl+Shift+PgUp/PgDn does nothing.
#
# A "tab" is a UIA TabItem that owns a close button. That keeps real document tabs
# (VS Code editors, browser tabs, terminal tabs) and skips sidebars and panel switchers.
# Coordinates are physical screen pixels; main.js converts them to overlay DIPs.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$AE = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
$Scope = [System.Windows.Automation.TreeScope]
$TabCond = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $CT::TabItem)
$ButtonCond = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $CT::Button)

# Apps whose default keymap moves the active tab with Ctrl+Shift+PgUp / PgDn.
$MoveApps = @('code', 'code - insiders', 'cursor', 'vscodium', 'windsurf', 'chrome', 'msedge', 'brave', 'firefox', 'vivaldi', 'opera', 'chromium')
# Chromium/Electron apps build their accessibility tree on the first query, so an empty
# first answer is retried once.
$WarmupRetryMs = 450
# SendKeys turns Shift+PgUp into a non-extended (numpad) key and sends no scan codes;
# Chromium reads both, so tab moves are typed with keybd_event, the extended-key flag
# and real scan codes.
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class KittyKeys {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
  const uint EXTENDED = 0x1, UP = 0x2, VK_TO_SCAN = 0;
  const byte CTRL = 0x11, SHIFT = 0x10;
  static void Key(byte vk, uint flags) { keybd_event(vk, (byte)MapVirtualKey(vk, VK_TO_SCAN), flags, UIntPtr.Zero); }
  public static void Chord(byte key) {
    Key(CTRL, 0); Key(SHIFT, 0);
    Key(key, EXTENDED); Key(key, EXTENDED | UP);
    Key(SHIFT, UP); Key(CTRL, UP);
  }
  // Ctrl+PgUp/PgDn: switch to the previous/next tab.
  public static void CtrlKey(byte key) {
    Key(CTRL, 0);
    Key(key, EXTENDED); Key(key, EXTENDED | UP);
    Key(CTRL, UP);
  }
}
"@
$VK_PRIOR = 0x21   # PgUp
$VK_NEXT = 0x22    # PgDn
# Two tabs belong to the same strip when their tops are this close (px).
$RowTolerance = 6

function Get-Root($hwnd) {
  return $AE::FromHandle([IntPtr]::new([long]$hwnd))
}

function Get-AppName($root) {
  try { return ([System.Diagnostics.Process]::GetProcessById($root.Current.ProcessId)).ProcessName.ToLower() }
  catch { return '' }
}

function Find-CloseButton($tab) {
  $buttons = $tab.FindAll($Scope::Descendants, $ButtonCond)
  if ($buttons.Count -gt 0) { return $buttons[0] }
  return $null
}

function Find-Tabs($root) {
  $items = $root.FindAll($Scope::Descendants, $TabCond)
  $tabs = @()
  foreach ($t in $items) {
    $close = Find-CloseButton $t
    if ($null -eq $close) { continue }
    $r = $t.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -lt 12 -or $r.Height -lt 12) { continue }
    $selected = $false
    try { $selected = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected } catch {}
    $tabs += [pscustomobject]@{
      element = $t
      name = $t.Current.Name
      x = [int]$r.X; y = [int]$r.Y; w = [int]$r.Width; h = [int]$r.Height
      selected = [bool]$selected
    }
  }
  return ,$tabs
}

function Get-TabList($hwnd) {
  $root = Get-Root $hwnd
  $app = Get-AppName $root
  $tabs = Find-Tabs $root
  if ($tabs.Count -eq 0) {
    Start-Sleep -Milliseconds $WarmupRetryMs
    $tabs = Find-Tabs $root
  }
  # Group into strips (rows), left to right.
  $strips = @()
  foreach ($t in ($tabs | Sort-Object y, x)) {
    $row = $null
    foreach ($s in $strips) { if ([math]::Abs($s[0].y - $t.y) -le $RowTolerance) { $row = $s; break } }
    $plain = [pscustomobject]@{ name = $t.name; x = $t.x; y = $t.y; w = $t.w; h = $t.h; selected = $t.selected }
    if ($null -eq $row) { $strips += , [System.Collections.ArrayList]@($plain) }
    else { [void]$row.Add($plain) }
  }
  $out = @()
  foreach ($s in $strips) { $out += , @($s | Sort-Object x) }
  return @{ app = $app; canMove = ($MoveApps -contains $app); strips = $out }
}

# Find the tab again: same name, nearest to where it was last seen.
function Resolve-Tab($cmd) {
  $root = Get-Root $cmd.hwnd
  $tabs = Find-Tabs $root
  $best = $null; $bestD = [double]::MaxValue
  foreach ($t in $tabs) {
    if ($t.name -ne $cmd.name) { continue }
    $d = [math]::Abs($t.x - $cmd.x) + [math]::Abs($t.y - $cmd.y)
    if ($d -lt $bestD) { $best = $t; $bestD = $d }
  }
  if ($null -eq $best) { throw "tab not found: $($cmd.name)" }
  return $best
}

function Invoke-Select($cmd) {
  $t = Resolve-Tab $cmd
  $t.element.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
  return @{ selected = $t.name }
}

function Invoke-Close($cmd) {
  $t = Resolve-Tab $cmd
  $btn = Find-CloseButton $t.element
  $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  return @{ closed = $t.name }
}

function Invoke-Move($cmd) {
  if ($cmd.dir -gt 0) { [KittyKeys]::Chord($VK_NEXT) } else { [KittyKeys]::Chord($VK_PRIOR) }
  return @{ moved = [int]$cmd.dir }
}

function Invoke-Cycle($cmd) {
  $n = [int]$cmd.n
  $key = if ($n -gt 0) { $VK_NEXT } else { $VK_PRIOR }
  for ($i = 0; $i -lt [Math]::Abs($n); $i++) { [KittyKeys]::CtrlKey($key); Start-Sleep -Milliseconds 60 }
  return @{ cycled = $n }
}

function Send-Reply($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 6))
  [Console]::Out.Flush()
}

Send-Reply @{ id = 0; ok = $true; result = 'ready' }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  $id = 0
  try {
    $cmd = $line | ConvertFrom-Json
    $id = $cmd.id
    switch ($cmd.cmd) {
      'tabs'   { $res = Get-TabList $cmd.hwnd }
      'select' { $res = Invoke-Select $cmd }
      'close'  { $res = Invoke-Close $cmd }
      'move'   { $res = Invoke-Move $cmd }
      'cycle'  { $res = Invoke-Cycle $cmd }
      default  { throw "unknown command $($cmd.cmd)" }
    }
    Send-Reply @{ id = $id; ok = $true; result = $res }
  } catch {
    Send-Reply @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
}

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { DomainError } from "../domain/errors.js";
import { isLanAddress } from "./network-printers.js";
import { listSystemPrinters } from "./printer-discovery.js";

const exec = promisify(execFile);
export type Queue = {
  name: string; status?: string; jobs?: number; driver?: string;
  host?: string; port?: number; protocol?: string; polling?: boolean;
};
export type Inventory = { queues: Queue[]; drivers: string[]; unavailable?: boolean };

async function powershell(script: string, extra: Record<string, string> = {}) {
  const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " + script
  ], { windowsHide: true, timeout: 12000, env: { ...process.env, ...extra } });
  return stdout.trim();
}

// Resolve the port object. Its display name can be an old IP, or just a nickname.
export async function inventory(): Promise<Inventory> {
  if (process.platform !== "win32") return { queues: await listSystemPrinters({ forceRefresh: true }), drivers: [] };
  const result = await powershell(`
    $ports=@{}
    Get-PrinterPort | ForEach-Object { $ports[$_.Name]=$_ }
    $queues=@(Get-Printer | ForEach-Object {
      $p=$ports[$_.PortName]
      $row=@{name=$_.Name;status=[string]$_.PrinterStatus;jobs=[int]$_.JobCount;driver=$_.DriverName}
      if ($p.PrinterHostAddress) {
        $row.host=$p.PrinterHostAddress; $row.port=[int]$p.PortNumber
        $row.protocol=[string]$p.Protocol; $row.polling=[bool]$p.SNMPEnabled
      }
      $row
    })
    $drivers=@(Get-PrinterDriver -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'TVSE? |EPSON TM-|Star TSP|POS-80|POS-58' } | Select-Object -ExpandProperty Name -Unique)
    @{queues=$queues;drivers=$drivers} | ConvertTo-Json -Depth 4 -Compress
  `);
  return JSON.parse(result) as Inventory;
}

// Use the local neighbor cache only. Never enumerate the subnet or return unrelated devices.
export async function printerNeighbors() {
  const entries = new Map<string, string>();
  if (process.platform !== "win32") return entries;
  const { stdout } = await exec("arp.exe", ["-a"], { timeout: 2000, windowsHide: true });
  for (const [, ip, mac] of stdout.matchAll(/^\s*([\d.]+)\s+([\da-f]{2}(?:-[\da-f]{2}){5})\s/gim)) {
    if (ip && mac && isLanAddress(ip) && !(parseInt(mac.slice(0, 2), 16) & 1) && mac !== "00-00-00-00-00-00") entries.set(ip, mac.toLowerCase());
  }
  return entries;
}

// A separate queue keeps old jobs and other apps' ports untouched. Reuse it only on an exact match.
export async function isolatedQueue(host: string, driver: string) {
  if (process.platform !== "win32" || !isLanAddress(host)) throw new DomainError("Use a Windows Hub and a local printer.", 400);
  const key = createHash("sha256").update(driver).digest("hex").slice(0, 8);
  const name = "Hub-" + host + "-" + key;
  try {
    await powershell(`
      $ip=$env:HUB_PRINT_IP; $driver=$env:HUB_PRINT_DRIVER; $name=$env:HUB_PRINT_QUEUE
      $port="Hub-RAW-$ip"
      if (!(Get-PrinterDriver | Where-Object Name -eq $driver)) { throw 'Driver missing' }
      $p=Get-PrinterPort -Name $port -ErrorAction SilentlyContinue
      if (!$p) {
        Add-PrinterPort -Name $port -PrinterHostAddress $ip -PortNumber 9100
        $p=Get-PrinterPort -Name $port
      }
      if ($p.PrinterHostAddress -ne $ip -or $p.PortNumber -ne 9100 -or [string]$p.Protocol -ne 'RAW' -or $p.SNMPEnabled) { throw 'Port mismatch' }
      $q=Get-Printer -Name $name -ErrorAction SilentlyContinue
      if (!$q) {
        Add-Printer -Name $name -DriverName $driver -PortName $port
        $q=Get-Printer -Name $name
      }
      if ($q.PortName -ne $port -or $q.DriverName -ne $driver -or $q.JobCount -ne 0) { throw 'Queue mismatch or busy' }
    `, { HUB_PRINT_IP: host, HUB_PRINT_DRIVER: driver, HUB_PRINT_QUEUE: name });
    return name;
  } catch {
    throw new DomainError("Windows couldn’t verify the dedicated queue. Check the driver and printer permissions, then refresh. Hub routing was not changed.", 409);
  }
}

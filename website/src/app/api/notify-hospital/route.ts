import { NextResponse } from "next/server";
import nodemailer from "nodemailer";

export const dynamic = "force-dynamic";

const TEST_ADDRESS = "neeldalvi3281@gmail.com";

interface NotifyPayload {
  incident?: {
    incident_id?: string;
    incident_type?: string;
    victim_count?: number;
    critical_count?: number;
    moderate_count?: number;
    low_count?: number;
  };
  teamName?: string;
  type?: string;
}

function esc(v: unknown): string {
  return String(v ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function htmlTemplate(input: {
  incidentId: string;
  incidentType: string;
  victimCount: number;
  critical: number;
  moderate: number;
  low: number;
  teamName: string;
  type: string;
}): string {
  const { incidentId, incidentType, victimCount, critical, moderate, low, teamName, type } = input;
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#0b0f14;color:#dbe4f0;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#111823;border:1px solid #1f2a3a;border-radius:10px;padding:20px;">
      <p style="margin:0;font-size:12px;letter-spacing:2px;color:#8fa0b5;">AEGIS COMMAND CENTRE</p>
      <h1 style="margin:8px 0 4px;font-size:20px;color:#ffffff;">Unit dispatched</h1>
      <p style="margin:0;font-size:13px;color:#8fa0b5;">${esc(new Date().toISOString().slice(0, 16).replace("T", " "))} UTC</p>
      <div style="margin-top:16px;background:#0b0f14;border:1px solid #1f2a3a;border-radius:8px;padding:14px;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#8fa0b5;">DISPATCHED UNIT</p>
        <p style="margin:0;font-size:16px;font-weight:bold;color:#ffffff;">${esc(teamName)}</p>
        <p style="margin:4px 0 0;font-size:13px;color:#dbe4f0;">${esc(type)}</p>
      </div>
      <div style="margin-top:12px;background:#0b0f14;border:1px solid #1f2a3a;border-radius:8px;padding:14px;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#8fa0b5;">INCIDENT</p>
        <p style="margin:0;font-size:13px;"><span style="color:#8fa0b5;">ID:</span> <span style="font-family:monospace;">${esc(incidentId)}</span></p>
        <p style="margin:4px 0 0;font-size:13px;"><span style="color:#8fa0b5;">Type:</span> ${esc(incidentType)}</p>
        <p style="margin:4px 0 0;font-size:13px;"><span style="color:#8fa0b5;">Total victims:</span> <b>${esc(victimCount)}</b></p>
      </div>
      <div style="margin-top:12px;background:#0b0f14;border:1px solid #1f2a3a;border-radius:8px;padding:14px;">
        <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#8fa0b5;">VICTIM SEVERITY BREAKDOWN</p>
        <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr>
            <td style="padding:8px;border:1px solid #1f2a3a;color:#ef4444;font-weight:bold;">CRITICAL</td>
            <td style="padding:8px;border:1px solid #1f2a3a;text-align:right;font-weight:bold;">${esc(critical)}</td>
          </tr>
          <tr>
            <td style="padding:8px;border:1px solid #1f2a3a;color:#f59e0b;font-weight:bold;">MODERATE</td>
            <td style="padding:8px;border:1px solid #1f2a3a;text-align:right;font-weight:bold;">${esc(moderate)}</td>
          </tr>
          <tr>
            <td style="padding:8px;border:1px solid #1f2a3a;color:#22c55e;font-weight:bold;">LOW</td>
            <td style="padding:8px;border:1px solid #1f2a3a;text-align:right;font-weight:bold;">${esc(low)}</td>
          </tr>
        </table>
      </div>
      <p style="margin:12px 0 0;font-size:11px;color:#8fa0b5;">Automated dispatch notification. Counts are live DB values at dispatch time.</p>
    </div>
  </div>
</body>
</html>`;
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    configured: !!(process.env.EMAIL_USER || TEST_ADDRESS) && !!process.env.EMAIL_PASS,
  });
}

export async function POST(req: Request) {
  const user = (process.env.EMAIL_USER || TEST_ADDRESS).replace(/^"|"$/g, "").trim();
  const pass = (process.env.EMAIL_PASS || "").replace(/^"|"$/g, "").trim();
  if (!user || !pass) {
    return NextResponse.json(
      { code: "NOT_CONFIGURED", message: "Email not configured — set EMAIL_USER + EMAIL_PASS" },
      { status: 503 },
    );
  }

  let body: NotifyPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "Invalid JSON body" }, { status: 400 });
  }

  const incident = body.incident ?? {};
  const teamName = (body.teamName || "").trim();
  const type = (body.type || "").trim();
  const incidentId = (incident.incident_id || "").trim();
  const incidentType = (incident.incident_type || "UNKNOWN").trim() || "UNKNOWN";
  const victimCount = Number(incident.victim_count ?? 0);
  const critical = Number(incident.critical_count ?? 0);
  const moderate = Number(incident.moderate_count ?? 0);
  const low = Number(incident.low_count ?? 0);

  if (!incidentId || !teamName || !type) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", message: "incident.incident_id + teamName + type required" },
      { status: 400 },
    );
  }
  if (![victimCount, critical, moderate, low].every((n) => Number.isFinite(n) && n >= 0)) {
    return NextResponse.json({ code: "INVALID_REQUEST", message: "victim counts must be >= 0" }, { status: 400 });
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: { user, pass },
  });

  const html = htmlTemplate({
    incidentId,
    incidentType,
    victimCount,
    critical,
    moderate,
    low,
    teamName,
    type,
  });

  try {
    await transporter.sendMail({
      from: user,
      to: TEST_ADDRESS,
      subject: `Dispatch: ${teamName} -> ${incidentType} (${critical}C/${moderate}M/${low}L)`,
      html,
      text: `Unit dispatched: ${teamName} (${type}) to ${incidentId} [${incidentType}]. Victims: ${victimCount} (${critical}C/${moderate}M/${low}L).`,
    });
    return NextResponse.json({ ok: true, to: TEST_ADDRESS });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Email send failed";
    if (/invalid login|username|password|auth/i.test(msg)) {
      return NextResponse.json({ code: "CONFIG", message: "Email auth failed — check EMAIL_USER/EMAIL_PASS (Gmail App Password)" }, { status: 500 });
    }
    return NextResponse.json({ code: "UPSTREAM", message: msg.slice(0, 300) }, { status: 502 });
  }
}

import { useMemo, useRef, useState } from "react";

// ── Theme (inspired by attached UI) ────────────────────────────
const T = {
  appBg: "#eef3f7",
  panel: "#ffffff",
  panelSoft: "#f4f8fb",
  panelDark: "#132437",
  panelDark2: "#203247",
  text: "#23263a",
  textDim: "#6f748d",
  border: "#e2e5f0",
  navy: "#18324a",
  coral: "#14b8a6",
  coralStrong: "#0ea5a4",
  yellow: "#f59e0b",
  teal: "#06b6d4",
  mint: "#34d399",
  red: "#f87171",
  orange: "#fb923c",
  blue: "#60a5fa",
  purple: "#6366f1",
  shadow: "0 12px 28px rgba(16, 37, 58, 0.08)",
};

const F = "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
const M = "'DM Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

// ── Inspection types ───────────────────────────────────────────
const BASE_TYPES = [
  { id: "site-safety", label: "Site Safety Walkthrough", group: "Inspections" },
  { id: "fire", label: "Fire Safety Inspection", group: "Inspections" },
  { id: "chemical", label: "Chemical Hazard Assessment", group: "Inspections" },
  { id: "ppe", label: "PPE Compliance Check", group: "Inspections" },
  { id: "machinery", label: "Machinery & Equipment", group: "Inspections" },
  { id: "ptw", label: "Permit-to-Work Verification", group: "Inspections" },
  { id: "emergency", label: "Emergency Preparedness", group: "Inspections" },
  { id: "environmental", label: "Environmental Compliance", group: "Inspections" },
  { id: "dialogue", label: "Safety Dialogue", group: "HSE Engagements" },
  { id: "sif", label: "SIF Checklist", group: "HSE Engagements" },
  { id: "lsc", label: "Life Saving Checks", group: "HSE Engagements" },
  { id: "lmra", label: "Last Minute Risk Assessment", group: "HSE Engagements" },
  { id: "tbt", label: "Toolbox Talk", group: "HSE Engagements" },
];

const GROUP_ORDER = ["Inspections", "HSE Engagements", "Custom Checklists"];

function typeColor(id) {
  if (id === "sif" || id === "lsc") return T.red;
  if (id === "lmra") return T.orange;
  if (id === "dialogue") return T.blue;
  if (id === "tbt") return T.teal;
  return T.coral;
}

// ── Prompt + checklist generation ──────────────────────────────
function buildPrompt(type, location, notes) {
  const ctx = `Location: \"${location || "industrial site"}\"\n${notes ? `Context: ${notes}` : ""}`;
  return `You are an expert HSE field inspector. Generate a checklist for ${type.label}.\n${ctx}\nReturn only JSON array [{id,category,item,risk}] with 12-16 specific checks.`;
}

async function generateChecklist(type, location, notes) {
  if (type.isCustom && Array.isArray(type.items) && type.items.length) {
    return type.items.map((i, idx) => ({ ...i, id: idx + 1 }));
  }

  const proxyUrl =
    (typeof window !== "undefined" && window.__SAFECHECK_PROXY_URL__) ||
    "/api/safecheck/generate-checklist";

  try {
    const res = await fetch(proxyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, location, notes, prompt: buildPrompt(type, location, notes) }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.items)) return data.items;
      if (Array.isArray(data)) return data;
    }
  } catch (_) {
    // fallback to local
  }
  return generateChecklistLocal(type, location, notes);
}

// ── Edge AI hooks (photo risk analysis + finding writing assist) ────────
async function edgeAnalyzePhotoForRisk({ item, photoDataUrl, location, checklistType }) {
  const base = (typeof window !== "undefined" && window.__SAFECHECK_EDGE_PROXY_URL__) || "/api/safecheck/edge";
  const root = String(base).endsWith("/") ? String(base).slice(0, -1) : String(base);
  try {
    const res = await fetch(root + "/analyze-photo-risk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        checklistType: checklistType?.label || checklistType,
        location,
        item: { category: item?.category, item: item?.item, risk: item?.risk, status: item?.status },
        image: photoDataUrl,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && (data.summary || Array.isArray(data.findings))) return data;
    }
  } catch (_) {
    // local fallback
  }
  return fallbackPhotoRiskAnalysis({ item, location });
}

function fallbackPhotoRiskAnalysis({ item, location }) {
  const risk = item?.risk || "medium";
  const priority = risk === "high" ? "Immediate" : risk === "medium" ? "Prompt" : "Planned";
  const control = risk === "high"
    ? "Verify critical controls on site and stop work if exposure persists."
    : risk === "medium"
      ? "Confirm controls are present and reinforce expectations before task continuation."
      : "Monitor and document during routine follow-up.";

  return {
    engine: "local-fallback",
    summary: "Potential " + risk + "-risk exposure observed for '" + (item?.item || "check") + "'" + (location ? " in " + location : "") + ".",
    findings: [
      { label: "Observed condition", text: "Photo attached as evidence for checklist item: " + (item?.item || "check") + "." },
      { label: "Risk interpretation", text: "This item is classified as " + risk + " risk. Priority for review: " + priority + "." },
      { label: "Recommended next step", text: control },
    ],
    suggestedFinding: (item?.item || "Condition observed") + ". Evidence captured in photo. " + control,
    confidence: risk === "high" ? 0.72 : risk === "medium" ? 0.64 : 0.58,
  };
}

async function edgeImproveFindingText({ item, note, analysis }) {
  const base = (typeof window !== "undefined" && window.__SAFECHECK_EDGE_PROXY_URL__) || "/api/safecheck/edge";
  const root = String(base).endsWith("/") ? String(base).slice(0, -1) : String(base);
  try {
    const res = await fetch(root + "/improve-finding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        item: { category: item?.category, item: item?.item, risk: item?.risk, status: item?.status },
        note,
        analysis,
        style: "clear-concise-actionable",
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.text === "string" && data.text.trim()) return data.text.trim();
    }
  } catch (_) {
    // local fallback
  }
  return fallbackImproveFindingText({ item, note, analysis });
}

function fallbackImproveFindingText({ item, note, analysis }) {
  const original = String(note || "").trim();
  const statusLabel = item?.status === "fail" ? "Non-conformance observed" : item?.status === "pass" ? "Control verified" : "Observation recorded";
  const severity = item?.risk ? (item.risk + "-risk") : "risk";
  const action = item?.status === "fail"
    ? "Assign corrective action owner and verify closure before/at next task execution."
    : "Maintain control standard and continue routine verification.";
  const evidence = analysis?.summary ? (" AI photo review: " + analysis.summary) : "";
  return (statusLabel + ": " + (item?.item || "Checklist item") + " (" + severity + "). " + (original || "Photo evidence captured.") + evidence + " " + action).split(" ").filter(Boolean).join(" ").trim();
}

function generateChecklistLocal(type, location, notes) {
  const area = (location || "work area").trim();
  const context = notes?.trim() ? ` (${notes.trim()})` : "";

  const LIB = {
    "site-safety": [
      ["Access & Housekeeping", `Walkways are clear and free of trip hazards in ${area}${context}`, "medium"],
      ["Access & Housekeeping", "Emergency exits and escape routes are unobstructed and marked", "high"],
      ["People & Behaviours", "Workers are using task-required PPE correctly", "high"],
      ["People & Behaviours", "Line-of-fire exposures are identified and corrected", "high"],
      ["Equipment", "Tools and portable equipment are inspected and in good condition", "medium"],
      ["Equipment", "Machine guards/interlocks are present and not bypassed", "high"],
      ["Conditions", "Lighting is adequate for the task", "low"],
      ["Conditions", "Ventilation is adequate and no unusual fumes are present", "medium"],
      ["Controls", "Task permit / risk assessment is available at point of work where required", "high"],
      ["Controls", "Emergency equipment (extinguishers/eyewash) is accessible", "high"],
      ["Readiness", "Spill kits are available and stocked", "medium"],
      ["Readiness", "Supervisor pre-job briefing was completed", "medium"],
    ],
    "fire": [
      ["Prevention", "Combustible waste is not accumulating near ignition sources", "high"],
      ["Prevention", "Hot work controls (permit, gas test, fire watch) are in place", "high"],
      ["Protection", "Fire extinguishers are in date and accessible", "high"],
      ["Protection", "Fire doors are not wedged open and remain functional", "high"],
      ["Escape", "Escape routes and assembly points are clearly identified", "high"],
      ["Escape", "Emergency signage/lighting is visible and serviceable", "medium"],
      ["Storage", "Flammables are stored in approved containers/cabinets", "high"],
      ["Storage", "Gas cylinders are secured and labelled", "high"],
      ["Electrical", "Electrical panels have required clearance", "high"],
      ["Housekeeping", "Dust/oily rag accumulation is controlled", "medium"],
      ["Awareness", "Personnel know alarm and evacuation procedure", "medium"],
      ["Monitoring", "Temporary heaters/electrical devices are used safely", "medium"],
    ],
    "chemical": [
      ["Identification", "Chemical containers are labelled and match contents", "high"],
      ["Identification", "Current SDS is accessible to workers", "high"],
      ["Handling", "Required PPE is specified and correctly worn", "high"],
      ["Handling", "Transfer setup prevents spills/splash exposure", "high"],
      ["Handling", "Ventilation/LEV is used where required", "high"],
      ["Storage", "Secondary containment is present and intact", "high"],
      ["Storage", "Incompatible chemicals are segregated", "high"],
      ["Waste", "Waste containers are labelled and not overfilled", "medium"],
      ["Emergency", "Eyewash/shower is accessible and inspected", "high"],
      ["Emergency", "Spill materials are appropriate and ready", "high"],
      ["Awareness", "Workers know spill/exposure response steps", "medium"],
      ["Integrity", "No evidence of leaks, corrosion, or damaged packaging", "high"],
    ],
    "dialogue": [
      ["Risk Awareness", "What is the highest consequence risk in today’s task?", "medium"],
      ["Risk Awareness", "What could go wrong even if the job feels routine?", "high"],
      ["Risk Awareness", "What changed since the job was planned?", "medium"],
      ["Controls", "Which control matters most and how will we verify it?", "high"],
      ["Controls", "What would make you stop work immediately?", "high"],
      ["Learning", "Any recent near miss relevant to this task?", "medium"],
      ["Learning", "Where does the procedure differ from real work?", "high"],
      ["Team", "Is anyone fatigued, rushed or distracted today?", "medium"],
      ["Team", "Who is new and what support do they need?", "low"],
      ["Communication", "How will the team communicate if conditions change?", "low"],
      ["Ownership", "What is your personal trigger to pause and reassess?", "medium"],
      ["Close", "What one action will we take now to reduce risk?", "medium"],
    ],
    "sif": [
      ["LOTO", "All hazardous energy sources identified and isolated before work starts", "high"],
      ["LOTO", "Zero-energy verification completed by work party", "high"],
      ["Working at Height", "Fall protection and anchor points are in place and suitable", "high"],
      ["Working at Height", "Dropped object controls are established", "high"],
      ["Line of Fire", "Personnel remain outside suspended/moving load line-of-fire", "high"],
      ["Line of Fire", "Exclusion zones are established and enforced", "high"],
      ["Confined Space", "Permit, gas test, attendant, and rescue plan are in place", "high"],
      ["Ground Disturbance", "Underground services are positively located before excavation", "high"],
      ["Ground Disturbance", "Excavation controls/barriers/support are adequate", "high"],
      ["Supervision", "Competent supervisor verified life-critical controls on site", "high"],
      ["Supervision", "Work is stopped if any life-critical control is missing", "high"],
      ["Authorization", "Only authorized personnel are executing the life-critical task", "high"],
    ],
    "lsc": [
      ["Work at Height", "Fall protection is used and connected whenever exposure exists", "high"],
      ["Energy Isolation", "Isolation/LOTO applied and verified before intervention", "high"],
      ["Confined Space", "Entry only with permit, gas test, attendant and rescue readiness", "high"],
      ["Driving", "Seat belts are worn and driving/mobile equipment rules followed", "high"],
      ["Safety Devices", "No guards/interlocks/protective devices are bypassed", "high"],
      ["Hot Work", "Hot work permit and fire controls are in place", "high"],
      ["Ground Disturbance", "Permit and utility identification completed before digging", "high"],
      ["Lifting", "Lifting plan and rigging controls are in place for critical lifts", "high"],
      ["Electrical", "Only authorized people perform electrical work", "high"],
      ["PPE", "Task-critical PPE is worn correctly without exceptions", "high"],
      ["Stop Work", "Worker demonstrates stop-work authority and willingness", "high"],
      ["Authorization", "Task is carried out only by competent personnel", "high"],
    ],
    "lmra": [
      ["Task Clarity", "Do I understand the task and next steps before starting?", "low"],
      ["Task Clarity", "Has anything changed since the briefing?", "medium"],
      ["Task Clarity", "Do I have the right permit/JSA/LMRA for this job and area?", "high"],
      ["Hazards", "Have I identified immediate hazards right now?", "medium"],
      ["Hazards", "Am I in line-of-fire or exposing others to it?", "high"],
      ["Controls", "Are required controls in place and working?", "high"],
      ["Controls", "Is the correct PPE available and worn properly?", "high"],
      ["Controls", "Are tools/equipment safe and fit for use?", "medium"],
      ["Readiness", "Do I know the emergency response and who to call?", "medium"],
      ["Readiness", "Am I fatigued, distracted, or rushing?", "medium"],
      ["Readiness", "Will I stop and reassess if conditions change?", "high"],
      ["Environment", "Are weather/lighting/access conditions affecting risk?", "medium"],
    ],
    "tbt": [
      ["Opening", "Explain today’s topic, task scope and why it matters", "low"],
      ["Opening", "Confirm who is present and late joiners expected", "low"],
      ["Hazards", "Discuss key hazards for the planned work", "medium"],
      ["Hazards", "Ask team to identify one extra hazard not yet listed", "medium"],
      ["Learning", "Share recent incident / near miss relevant to the task", "medium"],
      ["Controls", "Demonstrate critical controls and required PPE", "high"],
      ["Controls", "Confirm stop-work triggers and escalation path", "high"],
      ["Controls", "Verify permit/JSA/LMRA requirements before start", "high"],
      ["Emergency", "Review emergency actions, contacts, and muster point", "medium"],
      ["Engagement", "Ask questions to confirm understanding", "low"],
      ["Closure", "Summarize key actions and assign follow-up checks", "low"],
      ["Closure", "Capture attendance and evidence photo if required", "low"],
    ],
  };

  const genericTemplate = [
    ["Planning", `Task scope and work area in ${area}${context} are clearly defined`, "medium"],
    ["Planning", "Applicable permits / procedures / authorizations are in place", "high"],
    ["Hazards", "Key hazards are identified and communicated to the team", "high"],
    ["Hazards", "Line-of-fire and pinch point exposures are controlled", "high"],
    ["Controls", "Required PPE is suitable, available and worn correctly", "high"],
    ["Controls", "Tools and equipment are inspected and fit for use", "medium"],
    ["Controls", "Emergency equipment / response arrangements are ready", "high"],
    ["Site Conditions", "Housekeeping, access and lighting conditions are acceptable", "medium"],
    ["Site Conditions", "No visible leaks, damage or unsafe conditions present", "medium"],
    ["People", "People performing the work are competent and briefed", "medium"],
    ["People", "Stop-work authority and escalation path are understood", "high"],
    ["Close-out", "Required records and observations will be captured", "low"],
  ];

  const rows = LIB[type.id] || genericTemplate;
  return rows.map((r, idx) => ({ id: idx + 1, category: r[0], item: r[1], risk: r[2] }));
}

// ── Demo seed data (for smart dashboards) ──────────────────────
function seedHistory() {
  const mk = (typeId, label, location, auditor, daysAgo, statuses) => {
    const type = BASE_TYPES.find(t => t.id === typeId);
    const base = generateChecklistLocal(type, location, "seed").slice(0, statuses.length);
    const items = base.map((it, idx) => ({ ...it, status: statuses[idx], note: statuses[idx] === "fail" ? "Follow-up action required." : "", photos: [], aiAnalysis: null }));
    const pass = items.filter(i => i.status === "pass").length;
    const fail = items.filter(i => i.status === "fail").length;
    const na = items.filter(i => i.status === "na").length;
    const applicable = items.length - na;
    const score = applicable ? Math.round((pass / applicable) * 100) : 100;
    return {
      id: `hist-${Math.random().toString(36).slice(2, 9)}`,
      type,
      location,
      auditor,
      notes: "",
      startedAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
      completedAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000 + 40 * 60 * 1000).toISOString(),
      items,
      attendees: typeId === "tbt" ? ["John Smith", "M. Costa", "R. Patel"] : [],
      photos: [],
      score,
      fail,
    };
  };

  return [
    mk("site-safety", "Site Safety Walkthrough", "Area B", "Nuno Santos", 1, ["pass", "fail", "pass", "pass", "pass", "fail", "pass", "na", "pass", "pass", "fail", "pass"]),
    mk("tbt", "Toolbox Talk", "Packing Line", "Ana Silva", 2, ["pass", "pass", "pass", "pass", "pass", "pass", "fail", "pass", "pass", "pass", "pass", "pass"]),
    mk("ptw", "Permit-to-Work Verification", "Maintenance Bay", "J. Smith", 4, ["pass", "pass", "fail", "pass", "pass", "pass", "pass", "pass", "na", "pass", "pass", "pass"]),
    mk("sif", "SIF Checklist", "Tank Farm", "M. Oliveira", 7, ["pass", "pass", "pass", "pass", "fail", "pass", "pass", "pass", "pass", "pass", "pass", "pass"]),
  ];
}

// ── Style helpers ──────────────────────────────────────────────
const sx = {
  input: {
    width: "100%",
    background: "#fff",
    border: `1px solid ${T.border}`,
    color: T.text,
    borderRadius: 12,
    padding: "12px 14px",
    fontSize: 14,
    fontFamily: F,
    outline: "none",
    boxSizing: "border-box",
  },
  label: {
    display: "block",
    color: T.textDim,
    fontSize: 12,
    marginBottom: 8,
    fontFamily: F,
    fontWeight: 600,
  },
  card: {
    background: T.panel,
    border: `1px solid ${T.border}`,
    borderRadius: 16,
    boxShadow: T.shadow,
  },
  btn: (variant = "primary") => {
    const map = {
      primary: { background: T.coral, color: "#fff", border: `1px solid ${T.coral}` },
      secondary: { background: T.navy, color: "#fff", border: `1px solid ${T.navy}` },
      ghost: { background: "#fff", color: T.navy, border: `1px solid ${T.border}` },
      subtle: { background: T.panelSoft, color: T.text, border: `1px solid ${T.border}` },
    };
    return {
      ...map[variant],
      borderRadius: 12,
      padding: "10px 14px",
      fontSize: 13,
      fontWeight: 600,
      fontFamily: F,
      cursor: "pointer",
      transition: "all .15s ease",
      display: "inline-flex",
      alignItems: "center",
      gap: 8,
    };
  },
};

function badge(color, bg) {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    fontFamily: M,
    color: color || T.text,
    background: bg || `${color}20`,
    border: `1px solid ${(color || T.border)}30`,
  };
}

function statusColor(status) {
  if (status === "pass") return T.mint;
  if (status === "fail") return T.red;
  return T.textDim;
}

function riskColor(risk) {
  if (risk === "high") return T.red;
  if (risk === "medium") return T.yellow;
  return T.teal;
}

function groupBy(arr, fn) {
  return arr.reduce((acc, item) => {
    const k = fn(item);
    (acc[k] = acc[k] || []).push(item);
    return acc;
  }, {});
}

function formatDate(d) {
  return new Date(d).toLocaleDateString();
}

function formatDateTime(d) {
  return new Date(d).toLocaleString();
}

// ── Small visual components ────────────────────────────────────
function RingStat({ value = 0, label, color = T.coral, dark = false, suffix = "%" }) {
  const r = 20;
  const circ = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div style={{ textAlign: "center", minWidth: 78 }}>
      <div style={{ position: "relative", width: 54, height: 54, margin: "0 auto 8px" }}>
        <svg width="54" height="54" style={{ transform: "rotate(-90deg)" }}>
          <circle cx="27" cy="27" r={r} fill="none" stroke={dark ? "rgba(255,255,255,.15)" : T.border} strokeWidth="3" />
          <circle cx="27" cy="27" r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
            strokeDasharray={`${(v / 100) * circ} ${circ}`} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700, color: dark ? "#fff" : T.text, fontFamily: M }}>
          {suffix === "" ? Math.round(v) : "◔"}
        </div>
      </div>
      <div style={{ fontSize: 12, fontWeight: 700, color: dark ? "#fff" : T.text, fontFamily: F }}>{Math.round(v)}{suffix}</div>
      <div style={{ fontSize: 11, color: dark ? "rgba(255,255,255,.7)" : T.textDim, fontFamily: F }}>{label}</div>
    </div>
  );
}

function NumberStat({ value, label, dark = false, color }) {
  return (
    <div style={{ textAlign: "center", minWidth: 78 }}>
      <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1, color: color || (dark ? "#fff" : T.text), fontFamily: F }}>{value}</div>
      <div style={{ fontSize: 11, marginTop: 6, color: dark ? "rgba(255,255,255,.72)" : T.textDim, fontFamily: F }}>{label}</div>
    </div>
  );
}

function Tabs({ active, setActive }) {
  const tabs = [
    ["dashboard", "Dashboard"],
    ["setup", "Run Checklist"],
    ["studio", "Create Checklist"],
    ["analytics", "Smart Dashboards"],
  ];
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {tabs.map(([id, label]) => (
        <button
          key={id}
          onClick={() => setActive(id)}
          style={{
            ...sx.btn(active === id ? "secondary" : "ghost"),
            padding: "9px 12px",
            borderRadius: 999,
            boxShadow: active === id ? "0 6px 18px rgba(25,29,70,.15)" : "none",
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ── Smart dashboard data model ─────────────────────────────────
function computeDashboard(history) {
  const records = [...history].sort((a, b) => +new Date(b.completedAt || b.startedAt) - +new Date(a.completedAt || a.startedAt));
  const allItems = records.flatMap(r => (r.items || []).map(i => ({ ...i, record: r })));

  const failed = allItems.filter(i => i.status === "fail");
  const passed = allItems.filter(i => i.status === "pass");
  const na = allItems.filter(i => i.status === "na");
  const applicable = passed.length + failed.length;
  const completionRate = applicable ? Math.round((passed.length / applicable) * 100) : 0;

  const highIncidents = failed.filter(i => i.risk === "high").length;
  const medIncidents = failed.filter(i => i.risk === "medium").length;
  const lowIncidents = failed.filter(i => i.risk === "low").length;
  const totalIncidents = highIncidents + medIncidents + lowIncidents;
  const toPct = (n) => totalIncidents ? Math.round((n / totalIncidents) * 100) : 0;

  const actions = failed.slice(0, 12).map((item, idx) => {
    const dueBucket = idx % 3 === 0 ? "Overdue" : idx % 3 === 1 ? "Due 2 days" : "Incomplete";
    return {
      id: `${item.record.id}-${item.id}`,
      title: item.item,
      meta: `${formatDate(item.record.completedAt || item.record.startedAt)} · Assigned by ${item.record.auditor || "Supervisor"} · ${item.record.location || "Site"}`,
      status: dueBucket,
      uplift: item.risk === "high" ? 4 : item.risk === "medium" ? 2 : 1,
    };
  });

  const incidents = failed.slice(0, 12).map((item, idx) => ({
    id: `${item.record.id}-${item.id}-incident`,
    title: item.item,
    meta: `${formatDate(item.record.completedAt || item.record.startedAt)} · ${item.record.location || "Site"} · ${item.category}`,
    severity: item.risk === "high" ? "High" : item.risk === "medium" ? "Medium" : "Low",
    count: Math.max(1, (idx % 4) + (item.risk === "high" ? 8 : item.risk === "medium" ? 3 : 1)),
  }));

  const updates = (failed.length ? failed : allItems.slice(0, 3)).slice(0, 3).map((item, idx) => ({
    title: item.status === "fail" ? "Safety Alert" : "Coaching Observation",
    age: `${idx + 1} day${idx ? "s" : ""} ago`,
    message: item.status === "fail"
      ? `${item.item}. Please address via corrective action to reduce exposure.`
      : `${item.item}. Reinforce this control in next team briefing.`,
    uplift: item.risk === "high" ? 4 : 2,
  }));

  const byType = Object.entries(groupBy(records, r => r.type?.label || "Unknown"))
    .map(([label, list]) => ({
      label,
      count: list.length,
      avgScore: Math.round(list.reduce((a, r) => a + (r.score ?? scoreFromItems(r.items)), 0) / list.length),
      failCount: list.reduce((a, r) => a + (r.fail ?? (r.items || []).filter(i => i.status === "fail").length), 0),
      color: typeColor(list[0].type?.id),
    }))
    .sort((a, b) => b.count - a.count);

  const topRisks = Object.entries(groupBy(failed, i => i.category)).map(([category, list]) => ({
    category,
    count: list.length,
    highShare: list.filter(i => i.risk === "high").length,
  })).sort((a, b) => b.count - a.count).slice(0, 6);

  const trend = records.slice(0, 8).reverse().map((r, idx) => ({
    label: idx + 1,
    score: r.score ?? scoreFromItems(r.items),
    fails: (r.items || []).filter(i => i.status === "fail").length,
  }));

  return {
    records,
    updates,
    actions,
    incidents,
    metrics: {
      overdueActions: actions.filter(a => a.status === "Overdue").length,
      upcomingActions: actions.filter(a => a.status === "Due 2 days").length,
      actionsCompletePct: completionRate,
      incidentHighPct: toPct(highIncidents),
      incidentMedPct: toPct(medIncidents),
      incidentLowPct: toPct(lowIncidents),
      incidentTotal: totalIncidents,
      totalChecklists: records.length,
      avgScore: records.length ? Math.round(records.reduce((a, r) => a + (r.score ?? scoreFromItems(r.items)), 0) / records.length) : 0,
    },
    byType,
    topRisks,
    trend,
  };
}

function scoreFromItems(items = []) {
  const pass = items.filter(i => i.status === "pass").length;
  const fail = items.filter(i => i.status === "fail").length;
  return pass + fail ? Math.round((pass / (pass + fail)) * 100) : 100;
}

// ── Dashboard / Home (matches attached look & feel) ────────────
function DashboardHome({ dashboard, onGoSetup, onGoStudio, onOpenAnalytics, onOpenRecord }) {
  const { updates, metrics, records, topRisks } = dashboard;

  const statusPill = (s) => {
    const map = {
      High: [T.red, "rgba(248,113,113,.2)"],
      Medium: ["#8a6b00", "rgba(243,203,99,.45)"],
      Low: [T.navy, "#eef0fb"],
    };
    const [color, bg] = map[s] || [T.textDim, T.panelSoft];
    return <span style={badge(color, bg)}>{s}</span>;
  };

  return (
    <div>
      <section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 26, fontWeight: 800, color: T.text, fontFamily: F }}>SafeCheck Workspace</div>
            <div style={{ fontSize: 13, color: T.textDim, marginTop: 4, fontFamily: F }}>A unified workspace for checklist design, field execution, and insight-led safety management.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={sx.btn("ghost")} onClick={onOpenAnalytics}>📊 Smart Dashboards</button>
            <button style={sx.btn("secondary")} onClick={onGoStudio}>✨ Create Checklist</button>
            <button style={sx.btn("primary")} onClick={onGoSetup}>▶ Run Checklist</button>
          </div>
        </div>
      </section>

      <section style={{ marginBottom: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 10, fontFamily: F }}>Signals Feed</div>
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 10 }}>
          {updates.map((u, idx) => (
            <div key={idx} style={{
              borderRadius: 12,
              color: "#fff",
              padding: "12px 14px",
              background: idx % 2 ? "linear-gradient(135deg, #0ea5a4 0%, #18324a 100%)" : "linear-gradient(135deg, #2563eb 0%, #1f2937 100%)",
              boxShadow: "0 10px 20px rgba(93,22,74,.22)",
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, fontFamily: F }}>{u.title}</div>
                <div style={{ fontSize: 14, opacity: 0.85 }}>→</div>
              </div>
              <div style={{ fontSize: 11, opacity: 0.85, marginTop: 6, fontFamily: F }}>{u.age}</div>
              <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.35, fontWeight: 500, fontFamily: F }}>{u.message}</div>
            </div>
          ))}
        </div>
      </section>

      <section style={{ marginBottom: 22 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 10, fontFamily: F }}>Operational Pulse</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {/* Checklist Operations */}
          <div style={{ ...sx.card, padding: 10 }}>
            <div style={{ borderRadius: 14, padding: 16, background: T.panel }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: T.navy, fontFamily: F }}>Checklist Operations</div>
                  <div style={{ fontSize: 12, color: T.textDim, marginTop: 6, lineHeight: 1.35, maxWidth: 290, fontFamily: F }}>
                    Track completed runs, overall score trend, and recent checklist activity across the site.
                  </div>
                  <button style={{ ...sx.btn("ghost"), marginTop: 12, padding: "8px 12px" }} onClick={onOpenAnalytics}>Open Smart Dashboards</button>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <NumberStat value={metrics.totalChecklists} label="Runs" color={T.navy} />
                  <RingStat value={metrics.avgScore} label="Avg Score" color={T.mint} />
                  <RingStat value={metrics.actionsCompletePct} label="Completion" color={T.teal} />
                </div>
              </div>

              <div style={{ marginTop: 14, background: T.panelSoft, borderRadius: 12, border: `1px solid ${T.border}`, padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.text, marginBottom: 8, fontFamily: F }}>Recent checklist runs</div>
                {(records.length ? records : []).slice(0, 3).map((r) => (
                  <div key={r.id} style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: 10, padding: "8px 0", borderBottom: `1px solid ${T.border}` }}>
                    <div>
                      <div style={{ fontSize: 11, color: T.textDim, fontFamily: F }}>{formatDate(r.completedAt || r.startedAt)} · {r.location || "Site"} · {r.auditor || "Auditor"}</div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: T.navy, marginTop: 2, textDecoration: "underline", fontFamily: F }}>{r.type?.label || "Checklist"}</div>
                    </div>
                    <div><span style={badge(typeColor(r.type?.id || "site-safety"))}>{(r.score ?? scoreFromItems(r.items))}%</span></div>
                    <div style={{ color: T.textDim, alignSelf: "center" }}>→</div>
                  </div>
                ))}
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={sx.btn("primary")} onClick={onGoSetup}>Run Checklist</button>
                  <button style={sx.btn("secondary")} onClick={onGoStudio}>Create Checklist</button>
                </div>
              </div>
            </div>
          </div>

          {/* Risk Signals */}
          <div style={{ ...sx.card, padding: 10, background: T.panelDark, borderColor: "#183146" }}>
            <div style={{ borderRadius: 14, padding: 16, background: T.panelDark, color: "#fff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 700, color: "#fff", fontFamily: F }}>Risk Signals</div>
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.72)", marginTop: 6, lineHeight: 1.35, maxWidth: 270, fontFamily: F }}>
                    Live view of failure severity mix and recurring hotspot categories from completed checklist data.
                  </div>
                  <button style={{ ...sx.btn("ghost"), marginTop: 12, padding: "8px 12px", background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.35)" }} onClick={onOpenAnalytics}>Explore Insights</button>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <RingStat value={metrics.incidentHighPct} label="High" color={T.red} dark />
                  <RingStat value={metrics.incidentMedPct} label="Medium" color={T.yellow} dark />
                  <RingStat value={metrics.incidentLowPct} label="Low" color={T.teal} dark />
                </div>
              </div>

              <div style={{ marginTop: 14, background: T.panelDark2, borderRadius: 12, border: "1px solid rgba(255,255,255,.07)", padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#fff", marginBottom: 8, fontFamily: F }}>Top hotspots</div>
                {(topRisks.length ? topRisks : []).slice(0, 3).map((r) => {
                  const sev = r.highShare > 0 ? "High" : r.count >= 2 ? "Medium" : "Low";
                  return (
                    <div key={r.category} style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 8, padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,.08)" }}>
                      <div>
                        <div style={{ fontSize: 11, color: "rgba(255,255,255,.66)", fontFamily: F }}>Repeated failure category</div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: "#fff", marginTop: 2, fontFamily: F }}>{r.category}</div>
                      </div>
                      <div>{statusPill(sev)}</div>
                      <div style={{ alignSelf: "center", fontFamily: M, color: "#fff" }}>{r.count}</div>
                      <div style={{ color: "rgba(255,255,255,.7)", alignSelf: "center" }}>→</div>
                    </div>
                  );
                })}
                {topRisks.length === 0 && (
                  <div style={{ fontSize: 12, color: "rgba(255,255,255,.7)", fontFamily: F }}>No hotspots yet. Complete checklists to generate risk signals.</div>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <button style={sx.btn("primary")} onClick={onGoSetup}>Run New Checklist</button>
                  <button style={{ ...sx.btn("ghost"), background: "#fff", color: T.navy }} onClick={onOpenAnalytics}>View Smart Dashboards</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 10, fontFamily: F }}>Performance Radar</div>
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr", gap: 10 }}>
          <div style={{ ...sx.card, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: T.text, fontFamily: F }}>Checklist Performance</div>
                <div style={{ fontSize: 12, color: T.textDim, marginTop: 4, fontFamily: F }}>Average score and failure hotspots across completed checklists.</div>
              </div>
              <button style={sx.btn("ghost")} onClick={onOpenAnalytics}>Open smart dashboards</button>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {dashboard.byType.slice(0, 4).map((row) => (
                <div key={row.label} style={{ display: "grid", gridTemplateColumns: "1fr 72px 72px", gap: 10, alignItems: "center" }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: T.text, fontWeight: 700, fontFamily: F }}>
                      <span>{row.label}</span>
                      <span style={{ color: row.color }}>{row.avgScore}%</span>
                    </div>
                    <div style={{ marginTop: 6, height: 8, borderRadius: 999, background: T.panelSoft, border: `1px solid ${T.border}` }}>
                      <div style={{ width: `${row.avgScore}%`, height: "100%", borderRadius: 999, background: row.color }} />
                    </div>
                  </div>
                  <div style={{ textAlign: "center", background: T.panelSoft, borderRadius: 10, padding: "8px 0", border: `1px solid ${T.border}` }}>
                    <div style={{ fontWeight: 800, color: T.navy, fontFamily: M }}>{row.count}</div>
                    <div style={{ fontSize: 10, color: T.textDim, fontFamily: F }}>Runs</div>
                  </div>
                  <div style={{ textAlign: "center", background: T.panelSoft, borderRadius: 10, padding: "8px 0", border: `1px solid ${T.border}` }}>
                    <div style={{ fontWeight: 800, color: T.red, fontFamily: M }}>{row.failCount}</div>
                    <div style={{ fontSize: 10, color: T.textDim, fontFamily: F }}>Fails</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...sx.card, padding: 14 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: T.text, fontFamily: F }}>Recent Records</div>
            <div style={{ fontSize: 12, color: T.textDim, marginTop: 4, marginBottom: 10, fontFamily: F }}>Open a completed checklist for review.</div>
            <div style={{ display: "grid", gap: 8 }}>
              {records.slice(0, 4).map((r) => (
                <button key={r.id} onClick={() => onOpenRecord(r)} style={{
                  textAlign: "left",
                  border: `1px solid ${T.border}`,
                  background: "#fff",
                  borderRadius: 12,
                  padding: 10,
                  cursor: "pointer",
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: T.navy, fontFamily: F }}>{r.type.label}</div>
                    <span style={badge(typeColor(r.type.id))}>{r.score ?? scoreFromItems(r.items)}%</span>
                  </div>
                  <div style={{ marginTop: 4, fontSize: 11, color: T.textDim, fontFamily: F }}>{r.location} · {formatDate(r.completedAt || r.startedAt)}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

// ── Smart dashboards page ──────────────────────────────────────
function SmartDashboards({ dashboard, onBackToDashboard }) {
  const { metrics, trend, topRisks, byType } = dashboard;
  const maxFail = Math.max(1, ...trend.map(t => t.fails));

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 24, fontWeight: 800, color: T.text, fontFamily: F }}>Smart Dashboards</div>
          <div style={{ fontSize: 13, color: T.textDim, marginTop: 4, fontFamily: F }}>Auto-generated insights from completed checklists and observations.</div>
        </div>
        <button style={sx.btn("ghost")} onClick={onBackToDashboard}>← Back to dashboard</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginBottom: 12 }}>
        <div style={{ ...sx.card, padding: 14 }}><NumberStat value={metrics.totalChecklists} label="Completed checklists" color={T.navy} /></div>
        <div style={{ ...sx.card, padding: 14 }}><NumberStat value={`${metrics.avgScore}%`} label="Average score" color={T.mint} /></div>
        <div style={{ ...sx.card, padding: 14 }}><NumberStat value={metrics.incidentTotal} label="Total failed checks" color={T.red} /></div>
        <div style={{ ...sx.card, padding: 14 }}><NumberStat value={metrics.actionsCompletePct + "%"} label="Action completion proxy" color={T.coral} /></div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr", gap: 10, marginBottom: 12 }}>
        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Performance trend</div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, trend.length)}, 1fr)`, gap: 8, alignItems: "end", height: 190 }}>
            {trend.map((t, i) => (
              <div key={i} style={{ display: "grid", gap: 6, justifyItems: "center" }}>
                <div style={{ fontSize: 11, color: T.textDim, fontFamily: M }}>{t.score}%</div>
                <div style={{ width: "100%", maxWidth: 44, height: `${Math.max(18, t.score * 1.2)}px`, background: "linear-gradient(180deg, #ff8d7c 0%, #191d46 100%)", borderRadius: 8 }} />
                <div style={{ width: "100%", maxWidth: 44, height: `${Math.max(8, (t.fails / maxFail) * 46)}px`, background: "rgba(248,113,113,.22)", border: `1px solid rgba(248,113,113,.35)`, borderRadius: 8 }} />
                <div style={{ fontSize: 10, color: T.textDim, fontFamily: F }}>#{t.label}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span style={badge(T.coral, "rgba(255,141,124,.15)")}>Top bar = score</span>
            <span style={badge(T.red, "rgba(248,113,113,.12)")}>Bottom bar = failed checks</span>
          </div>
        </div>

        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Risk mix</div>
          <div style={{ display: "flex", justifyContent: "space-around", gap: 4 }}>
            <RingStat value={metrics.incidentHighPct} label="High" color={T.red} />
            <RingStat value={metrics.incidentMedPct} label="Medium" color={T.yellow} />
            <RingStat value={metrics.incidentLowPct} label="Low" color={T.teal} />
          </div>
          <div style={{ marginTop: 14, fontSize: 12, color: T.textDim, lineHeight: 1.4, fontFamily: F }}>
            Insight: prioritize categories with repeated high-risk failures and low average score across recent runs.
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Top failure hotspots</div>
          <div style={{ display: "grid", gap: 10 }}>
            {topRisks.length ? topRisks.map((r) => (
              <div key={r.category}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6, fontFamily: F }}>
                  <span style={{ fontWeight: 700, color: T.text }}>{r.category}</span>
                  <span style={{ color: T.textDim }}>{r.count} fails · {r.highShare} high</span>
                </div>
                <div style={{ height: 10, borderRadius: 999, background: T.panelSoft, border: `1px solid ${T.border}` }}>
                  <div style={{ width: `${Math.min(100, r.count * 16)}%`, height: "100%", background: T.red, borderRadius: 999 }} />
                </div>
              </div>
            )) : <div style={{ color: T.textDim, fontSize: 12, fontFamily: F }}>No failures recorded yet.</div>}
          </div>
        </div>

        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Checklist portfolio performance</div>
          <div style={{ display: "grid", gap: 8 }}>
            {byType.map((tRow) => (
              <div key={tRow.label} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center", border: `1px solid ${T.border}`, borderRadius: 12, padding: 10 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.text, fontFamily: F }}>{tRow.label}</div>
                  <div style={{ fontSize: 11, color: T.textDim, marginTop: 2, fontFamily: F }}>{tRow.count} run(s) · {tRow.failCount} fails</div>
                </div>
                <span style={badge(tRow.color)}>{tRow.avgScore}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Checklist Studio (create your checklist) ───────────────────
function ChecklistStudio({ onSaveTemplate, customTemplates, onRunTemplate }) {
  const [templateName, setTemplateName] = useState("");
  const [category, setCategory] = useState("General");
  const [itemText, setItemText] = useState("");
  const [risk, setRisk] = useState("medium");
  const [rows, setRows] = useState([
    { id: 1, category: "General", item: "Task scope and work area are clearly understood", risk: "medium" },
    { id: 2, category: "Controls", item: "Critical controls are in place before work starts", risk: "high" },
    { id: 3, category: "People", item: "People are competent and briefed for the task", risk: "medium" },
  ]);

  function addRow() {
    const text = itemText.trim();
    if (!text) return;
    setRows(prev => [...prev, { id: prev.length + 1, category: category.trim() || "General", item: text, risk }]);
    setItemText("");
  }

  function removeRow(id) {
    setRows(prev => prev.filter(r => r.id !== id).map((r, idx) => ({ ...r, id: idx + 1 })));
  }

  function save() {
    const name = templateName.trim();
    if (!name || rows.length < 3) return;
    onSaveTemplate({
      id: `custom-${Date.now()}`,
      label: name,
      group: "Custom Checklists",
      isCustom: true,
      items: rows.map((r, idx) => ({ id: idx + 1, category: r.category, item: r.item, risk: r.risk })),
    });
    setTemplateName("");
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 24, fontWeight: 800, color: T.text, fontFamily: F }}>Create your checklist</div>
          <div style={{ fontSize: 13, color: T.textDim, marginTop: 4, fontFamily: F }}>Build custom templates and run them in the same inspection workflow.</div>
        </div>
        <span style={badge(T.purple, "rgba(124,58,237,.12)")}>Checklist Studio</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 10 }}>
        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 10, marginBottom: 12 }}>
            <div>
              <label style={sx.label}>Template name</label>
              <input style={sx.input} value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="e.g. Work at Height Supervisor Check" />
            </div>
            <div>
              <label style={sx.label}>Default risk</label>
              <select style={sx.input} value={risk} onChange={(e) => setRisk(e.target.value)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div style={{ ...sx.card, boxShadow: "none", background: T.panelSoft, padding: 12, borderRadius: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.text, marginBottom: 8, fontFamily: F }}>Add checklist item</div>
            <div style={{ display: "grid", gridTemplateColumns: "180px 1fr 120px auto", gap: 8, alignItems: "end" }}>
              <div>
                <label style={sx.label}>Category</label>
                <input style={sx.input} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Controls" />
              </div>
              <div>
                <label style={sx.label}>Checklist item</label>
                <input style={sx.input} value={itemText} onChange={(e) => setItemText(e.target.value)} placeholder="Critical controls are verified on site" onKeyDown={(e) => e.key === "Enter" && addRow()} />
              </div>
              <div>
                <label style={sx.label}>Risk</label>
                <select style={sx.input} value={risk} onChange={(e) => setRisk(e.target.value)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <button style={sx.btn("secondary")} onClick={addRow}>+ Add</button>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.text, marginBottom: 8, fontFamily: F }}>Template preview ({rows.length} items)</div>
            <div style={{ display: "grid", gap: 8, maxHeight: 380, overflow: "auto", paddingRight: 2 }}>
              {rows.map((r) => (
                <div key={r.id} style={{ border: `1px solid ${T.border}`, borderRadius: 12, background: "#fff", padding: 10, display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
                  <div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 5 }}>
                      <span style={badge(typeColor("site-safety"), "rgba(255,141,124,.12)")}>{r.category}</span>
                      <span style={badge(riskColor(r.risk), `${riskColor(r.risk)}18`)}>{r.risk}</span>
                    </div>
                    <div style={{ fontSize: 13, color: T.text, fontFamily: F }}>{r.item}</div>
                  </div>
                  <button style={sx.btn("ghost")} onClick={() => removeRow(r.id)}>Remove</button>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12, color: T.textDim, fontFamily: F }}>Tip: combine this with the AI generator in Run Checklist for quick starting drafts.</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={sx.btn("ghost")} onClick={() => setRows([])}>Clear</button>
              <button style={{ ...sx.btn("primary"), opacity: templateName.trim() && rows.length >= 3 ? 1 : 0.5 }} onClick={save} disabled={!templateName.trim() || rows.length < 3}>Save Template</button>
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ ...sx.card, padding: 14 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 8, fontFamily: F }}>Smart checklist features</div>
            <ul style={{ margin: 0, paddingLeft: 18, color: T.textDim, fontSize: 13, lineHeight: 1.5, fontFamily: F }}>
              <li>Create reusable custom templates</li>
              <li>Run any template in the field checklist workflow</li>
              <li>Track completion score and failed checks</li>
              <li>Feed smart dashboards automatically</li>
              <li>Works offline with local checklist fallback</li>
            </ul>
          </div>

          <div style={{ ...sx.card, padding: 14 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 8, fontFamily: F }}>Saved custom checklists</div>
            <div style={{ display: "grid", gap: 8 }}>
              {customTemplates.length === 0 && (
                <div style={{ color: T.textDim, fontSize: 12, fontFamily: F }}>No custom templates yet. Save one to reuse it in the Run Checklist page.</div>
              )}
              {customTemplates.map((t) => (
                <div key={t.id} style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, background: "#fff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: T.navy, fontFamily: F }}>{t.label}</div>
                      <div style={{ fontSize: 11, color: T.textDim, marginTop: 3, fontFamily: F }}>{t.items.length} item(s)</div>
                    </div>
                    <button style={sx.btn("secondary")} onClick={() => onRunTemplate(t)}>Run</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Setup / New inspection ─────────────────────────────────────
function Setup({ allTypes, onCreate, onOpenStudio, preselectedTypeId }) {
  const [typeId, setTypeId] = useState(preselectedTypeId || (allTypes[0]?.id ?? "site-safety"));
  const [location, setLocation] = useState("");
  const [auditor, setAuditor] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const type = allTypes.find(t => t.id === typeId) || allTypes[0];
  const groups = GROUP_ORDER
    .map((g) => ({ name: g, types: allTypes.filter(t => t.group === g) }))
    .filter(g => g.types.length > 0);

  async function start() {
    if (!type) return;
    setLoading(true);
    setError("");
    try {
      const items = await generateChecklist(type, location, notes);
      onCreate({
        id: `run-${Date.now()}`,
        type,
        location,
        auditor,
        notes,
        startedAt: new Date().toISOString(),
        attendees: [],
        photos: [],
        items: items.map((i, idx) => ({
          id: idx + 1,
          category: i.category || "General",
          item: i.item,
          risk: i.risk || "medium",
          status: "pending",
          note: i.note || "",
          photos: Array.isArray(i.photos) ? i.photos : [],
          aiAnalysis: i.aiAnalysis || null,
          aiBusy: false,
          writeBusy: false,
          aiError: "",
        })),
      });
    } catch (e) {
      setError(e?.message || "Failed to create checklist");
    } finally {
      setLoading(false);
    }
  }

  const isTBT = type?.id === "tbt";

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 24, fontWeight: 800, color: T.text, fontFamily: F }}>Run Checklist</div>
          <div style={{ fontSize: 13, color: T.textDim, marginTop: 4, fontFamily: F }}>Generate or select a checklist and start the field workflow.</div>
        </div>
        <button style={sx.btn("secondary")} onClick={onOpenStudio}>✨ Create your checklist</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.05fr .95fr", gap: 10 }}>
        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 10, fontFamily: F }}>Checklist type</div>
          {groups.map((g) => (
            <div key={g.name} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: T.textDim, fontWeight: 700, marginBottom: 8, fontFamily: M, textTransform: "uppercase" }}>{g.name}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {g.types.map((t) => {
                  const active = t.id === typeId;
                  const c = typeColor(t.id);
                  return (
                    <button key={t.id} onClick={() => setTypeId(t.id)} style={{
                      textAlign: "left",
                      background: active ? `${c}14` : "#fff",
                      border: `1px solid ${active ? `${c}66` : T.border}`,
                      color: active ? T.text : T.text,
                      borderRadius: 12,
                      padding: "10px 12px",
                      cursor: "pointer",
                    }}>
                      <div style={{ fontSize: 12, fontWeight: 700, fontFamily: F }}>{t.label}</div>
                      <div style={{ marginTop: 5 }}><span style={badge(c)}>{t.group}</span></div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ ...sx.card, padding: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.text, marginBottom: 10, fontFamily: F }}>Checklist setup</div>
            <div style={{ display: "grid", gap: 10 }}>
              <div>
                <label style={sx.label}>Location / Area</label>
                <input style={sx.input} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Area B / Tank Farm" />
              </div>
              <div>
                <label style={sx.label}>{isTBT ? "Facilitator" : "Lead auditor"}</label>
                <input style={sx.input} value={auditor} onChange={(e) => setAuditor(e.target.value)} placeholder="Full name" />
              </div>
              <div>
                <label style={sx.label}>Context / notes (optional)</label>
                <textarea style={{ ...sx.input, minHeight: 84, resize: "vertical" }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isTBT ? "Topic, team, task, recent event..." : "Specific hazards, incident references, focus area..."} />
              </div>
              {error && (
                <div style={{ border: `1px solid rgba(248,113,113,.35)`, background: "rgba(248,113,113,.08)", color: T.red, borderRadius: 12, padding: 10, fontSize: 12, fontFamily: F }}>
                  {error}
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={{ fontSize: 12, color: T.textDim, fontFamily: F }}>
                  AI-ready via backend proxy (<span style={{ fontFamily: M }}>window.__SAFECHECK_PROXY_URL__</span>) with local fallback.
                </div>
                <button style={{ ...sx.btn("primary"), opacity: loading ? 0.7 : 1 }} onClick={start} disabled={loading}>
                  {loading ? "Generating..." : "Generate & Start"}
                </button>
              </div>
            </div>
          </div>

          <div style={{ ...sx.card, padding: 14, background: T.panelDark, borderColor: "#202654" }}>
            <div style={{ color: "#fff", fontSize: 14, fontWeight: 700, fontFamily: F }}>Smart dashboard impact</div>
            <div style={{ color: "rgba(255,255,255,.72)", fontSize: 12, marginTop: 6, lineHeight: 1.45, fontFamily: F }}>
              Every completed checklist automatically updates the action tracker, incident severity mix, and performance trend dashboards.
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
              <div style={{ flex: 1, background: "rgba(255,255,255,.07)", borderRadius: 12, padding: 10 }}>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.7)", fontFamily: F }}>Auto KPIs</div>
                <div style={{ fontSize: 13, color: "#fff", marginTop: 5, fontWeight: 700, fontFamily: F }}>Score, fails, risk mix</div>
              </div>
              <div style={{ flex: 1, background: "rgba(255,255,255,.07)", borderRadius: 12, padding: 10 }}>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.7)", fontFamily: F }}>Insights</div>
                <div style={{ fontSize: 13, color: "#fff", marginTop: 5, fontWeight: 700, fontFamily: F }}>Hotspots & trends</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Toolbox Talk extras ────────────────────────────────────────
function TBTExtras({ attendees, setAttendees, photos, setPhotos }) {
  const [name, setName] = useState("");
  const fileRef = useRef(null);

  function addAttendee() {
    const n = name.trim();
    if (!n) return;
    setAttendees(prev => [...prev, n]);
    setName("");
  }

  function removeAttendee(i) {
    setAttendees(prev => prev.filter((_, idx) => idx !== i));
  }

  function handlePhoto(e) {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => setPhotos(prev => [...prev, { src: ev.target.result, name: file.name, ts: new Date().toLocaleTimeString() }]);
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  }

  return (
    <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      <div style={{ ...sx.card, padding: 12, boxShadow: "none" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: T.text, marginBottom: 8, fontFamily: F }}>Attendees</div>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input style={sx.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add attendee" onKeyDown={(e) => e.key === "Enter" && addAttendee()} />
          <button style={sx.btn("secondary")} onClick={addAttendee}>Add</button>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {attendees.map((a, i) => (
            <span key={i} style={{ ...badge(T.teal, "rgba(45,212,191,.12)"), display: "inline-flex", alignItems: "center" }}>
              {a}
              <button onClick={() => removeAttendee(i)} style={{ marginLeft: 6, background: "transparent", border: 0, cursor: "pointer", color: T.textDim }}>×</button>
            </span>
          ))}
          {attendees.length === 0 && <span style={{ color: T.textDim, fontSize: 12, fontFamily: F }}>No attendees added yet.</span>}
        </div>
      </div>

      <div style={{ ...sx.card, padding: 12, boxShadow: "none" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: T.text, marginBottom: 8, fontFamily: F }}>Photos</div>
        <input ref={fileRef} type="file" accept="image/*" multiple capture="environment" style={{ display: "none" }} onChange={handlePhoto} />
        <button style={sx.btn("ghost")} onClick={() => fileRef.current?.click()}>📷 Capture / Upload</button>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 8, marginTop: 10 }}>
          {photos.map((p, i) => (
            <div key={i} style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}` }}>
              <img src={p.src} alt={p.name} style={{ width: "100%", height: 72, objectFit: "cover", display: "block" }} />
              <button onClick={() => setPhotos(prev => prev.filter((_, idx) => idx !== i))} style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,.55)", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer" }}>×</button>
            </div>
          ))}
          {photos.length === 0 && <span style={{ color: T.textDim, fontSize: 12, fontFamily: F }}>No photos uploaded.</span>}
        </div>
      </div>
    </div>
  );
}

// ── Field inspection view ──────────────────────────────────────
function Inspection({ inspection, onComplete, onCancel }) {
  const [items, setItems] = useState(inspection.items || []);
  const [attendees, setAttendees] = useState(inspection.attendees || []);
  const [photos, setPhotos] = useState(inspection.photos || []);
  const [openNote, setOpenNote] = useState(null);

  const isLifeCritical = inspection.type.id === "sif" || inspection.type.id === "lsc";
  const isTBT = inspection.type.id === "tbt";
  const grouped = groupBy(items, i => i.category);
  const answered = items.filter(i => i.status !== "pending").length;
  const progress = items.length ? Math.round((answered / items.length) * 100) : 0;
  const allDone = answered === items.length && items.length > 0;
  const tColor = typeColor(inspection.type.id);

  function mark(id, value) {
    setItems(prev => prev.map(i => i.id === id ? { ...i, status: i.status === value ? "pending" : value } : i));
  }

  function setNote(id, note) {
    setItems(prev => prev.map(i => i.id === id ? { ...i, note } : i));
  }

  function updateItem(id, patch) {
    setItems(prev => prev.map(i => {
      if (i.id !== id) return i;
      return typeof patch === "function" ? patch(i) : { ...i, ...patch };
    }));
  }

  function handleItemPhoto(id, e) {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const src = ev?.target?.result;
        if (!src) return;
        updateItem(id, (it) => ({
          ...it,
          photos: [...(it.photos || []), { src, name: file.name, ts: new Date().toLocaleTimeString() }],
        }));
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  }

  function removeItemPhoto(id, index) {
    updateItem(id, (it) => ({ ...it, photos: (it.photos || []).filter((_, idx) => idx !== index) }));
  }

  async function analyzeItemRisk(item) {
    const latestPhoto = (item.photos || []).slice(-1)[0];
    if (!latestPhoto?.src) return;
    updateItem(item.id, { aiBusy: true, aiError: "" });
    try {
      const analysis = await edgeAnalyzePhotoForRisk({
        item,
        photoDataUrl: latestPhoto.src,
        location: inspection.location,
        checklistType: inspection.type,
      });
      updateItem(item.id, { aiAnalysis: analysis, aiBusy: false });
    } catch (e) {
      updateItem(item.id, { aiBusy: false, aiError: e?.message || "AI photo analysis failed" });
    }
  }

  async function improveFindingText(item) {
    updateItem(item.id, { writeBusy: true, aiError: "" });
    try {
      const improved = await edgeImproveFindingText({ item, note: item.note || "", analysis: item.aiAnalysis || null });
      updateItem(item.id, { note: improved, writeBusy: false });
    } catch (e) {
      updateItem(item.id, { writeBusy: false, aiError: e?.message || "AI writing assist failed" });
    }
  }

  const statusBtn = (item, value, label) => {
    const c = value === "pass" ? T.mint : value === "fail" ? T.red : T.textDim;
    const active = item.status === value;
    return (
      <button onClick={() => mark(item.id, value)} style={{
        border: `1px solid ${active ? `${c}66` : T.border}`,
        background: active ? `${c}14` : "#fff",
        color: active ? c : T.textDim,
        borderRadius: 10,
        padding: "6px 10px",
        fontSize: 12,
        fontWeight: 700,
        fontFamily: M,
        cursor: "pointer",
      }}>{label}</button>
    );
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button style={sx.btn("ghost")} onClick={onCancel}>← Back</button>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.text, fontFamily: F }}>{inspection.type.label}</div>
            <span style={badge(tColor)}>{inspection.type.group}</span>
          </div>
          <div style={{ fontSize: 12, color: T.textDim, marginTop: 6, fontFamily: F }}>
            {[inspection.location || "No location", inspection.auditor || "No auditor", formatDateTime(inspection.startedAt)].join(" · ")}
          </div>
        </div>

        <div style={{ ...sx.card, padding: 12, minWidth: 220 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: T.textDim, fontFamily: F }}>Progress</span>
            <span style={badge(tColor)}>{progress}%</span>
          </div>
          <div style={{ height: 10, borderRadius: 999, background: T.panelSoft, border: `1px solid ${T.border}` }}>
            <div style={{ width: `${progress}%`, height: "100%", background: tColor, borderRadius: 999 }} />
          </div>
          <div style={{ fontSize: 11, color: T.textDim, marginTop: 8, fontFamily: F }}>{answered}/{items.length} items answered</div>
        </div>
      </div>

      {isLifeCritical && (
        <div style={{ marginBottom: 10, borderRadius: 12, padding: 10, border: `1px solid rgba(248,113,113,.35)`, background: "rgba(248,113,113,.08)", color: T.red, fontSize: 12, fontFamily: F }}>
          ⚠ Life-critical checklist: a single FAIL should stop work until controls are restored and re-verified.
        </div>
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {Object.entries(grouped).map(([cat, catItems]) => (
          <div key={cat} style={{ ...sx.card, padding: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: T.text, fontFamily: F }}>{cat}</div>
              <span style={badge(tColor)}>{catItems.length} item(s)</span>
            </div>

            {catItems.map((item) => (
              <div key={item.id} style={{ border: `1px solid ${T.border}`, background: "#fff", borderRadius: 12, marginBottom: 8, overflow: "hidden" }}>
                <div style={{ padding: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "start" }}>
                    <div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                        <span style={badge(riskColor(item.risk), `${riskColor(item.risk)}16`)}>{item.risk}</span>
                        {item.status !== "pending" && <span style={badge(statusColor(item.status), `${statusColor(item.status)}16`)}>{item.status === "na" ? "N/A" : item.status.toUpperCase()}</span>}
                      </div>
                      <div style={{ color: T.text, fontSize: 13, lineHeight: 1.45, fontFamily: F }}>{item.item}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      {statusBtn(item, "pass", isTBT ? "DONE" : "PASS")}
                      {statusBtn(item, "fail", isTBT ? "SKIP" : "FAIL")}
                      {!isLifeCritical && statusBtn(item, "na", "N/A")}
                      <button style={{ ...sx.btn("ghost"), padding: "6px 10px", borderRadius: 10 }} onClick={() => setOpenNote(openNote === item.id ? null : item.id)}>
                        ✎ Note
                      </button>
                    </div>
                  </div>
                </div>
                {openNote === item.id && (
                  <div style={{ borderTop: `1px solid ${T.border}`, padding: 10, background: T.panelSoft }}>
                    <div style={{ display: "grid", gap: 10 }}>
                      <div>
                        <label style={sx.label}>Observation / evidence note</label>
                        <textarea style={{ ...sx.input, minHeight: 68, resize: "vertical" }} value={item.note || ""} onChange={(e) => setNote(item.id, e.target.value)} placeholder="Add observation / evidence / follow-up..." />
                      </div>

                      <div style={{ ...sx.card, boxShadow: "none", background: "#fff", padding: 10, borderRadius: 12 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: T.text, fontFamily: F }}>Photo evidence (per checklist item)</div>
                            <div style={{ fontSize: 11, color: T.textDim, marginTop: 2, fontFamily: F }}>Add photos and optionally analyze the latest image with Edge AI.</div>
                          </div>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <label style={{ ...sx.btn("ghost"), padding: "6px 10px", borderRadius: 10, cursor: "pointer" }}>
                              📷 Add photo
                              <input type="file" accept="image/*" multiple capture="environment" style={{ display: "none" }} onChange={(e) => handleItemPhoto(item.id, e)} />
                            </label>
                            <button style={{ ...sx.btn("ghost"), padding: "6px 10px", borderRadius: 10, opacity: (item.photos || []).length ? 1 : 0.5 }} disabled={!(item.photos || []).length || item.aiBusy} onClick={() => analyzeItemRisk(item)}>
                              {item.aiBusy ? "Analyzing..." : "🧠 Analyze risk"}
                            </button>
                            <button style={{ ...sx.btn("secondary"), padding: "6px 10px", borderRadius: 10, opacity: (item.note || item.aiAnalysis) ? 1 : 0.5 }} disabled={!(item.note || item.aiAnalysis) || item.writeBusy} onClick={() => improveFindingText(item)}>
                              {item.writeBusy ? "Improving..." : "✨ Improve finding"}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 8, marginTop: 10 }}>
                          {(item.photos || []).map((p, idx) => (
                            <div key={idx} style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: `1px solid ${T.border}` }}>
                              <img src={p.src} alt={p.name || `photo-${idx + 1}`} style={{ width: "100%", height: 72, objectFit: "cover", display: "block" }} />
                              <button onClick={() => removeItemPhoto(item.id, idx)} style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,.55)", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer" }}>×</button>
                            </div>
                          ))}
                          {(item.photos || []).length === 0 && <div style={{ fontSize: 11, color: T.textDim, fontFamily: F }}>No item photos yet.</div>}
                        </div>

                        {item.aiError && (
                          <div style={{ marginTop: 10, border: `1px solid rgba(248,113,113,.35)`, background: "rgba(248,113,113,.08)", color: T.red, borderRadius: 10, padding: 8, fontSize: 11, fontFamily: F }}>
                            {item.aiError}
                          </div>
                        )}

                        {item.aiAnalysis && (
                          <div style={{ marginTop: 10, border: `1px solid ${T.border}`, background: T.panelSoft, borderRadius: 10, padding: 10 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: T.text, fontFamily: F }}>Edge AI risk interpretation</div>
                              {typeof item.aiAnalysis.confidence === "number" && <span style={badge(T.purple, "rgba(99,102,241,.12)")}>{Math.round(item.aiAnalysis.confidence * 100)}% conf.</span>}
                            </div>
                            {item.aiAnalysis.summary && <div style={{ marginTop: 6, fontSize: 12, color: T.text, lineHeight: 1.4, fontFamily: F }}>{item.aiAnalysis.summary}</div>}
                            {Array.isArray(item.aiAnalysis.findings) && item.aiAnalysis.findings.length > 0 && (
                              <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                                {item.aiAnalysis.findings.slice(0, 3).map((f, idx) => (
                                  <div key={idx} style={{ fontSize: 11, color: T.textDim, fontFamily: F }}>
                                    <strong style={{ color: T.text }}>{f.label}:</strong> {f.text}
                                  </div>
                                ))}
                              </div>
                            )}
                            {item.aiAnalysis.suggestedFinding && (
                              <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                                <div style={{ fontSize: 11, color: T.textDim, fontFamily: F, flex: 1 }}>Suggested finding available from photo analysis.</div>
                                <button style={{ ...sx.btn("ghost"), padding: "6px 10px", borderRadius: 10 }} onClick={() => setNote(item.id, item.aiAnalysis.suggestedFinding)}>Use suggestion</button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      {isTBT && <TBTExtras attendees={attendees} setAttendees={setAttendees} photos={photos} setPhotos={setPhotos} />}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
        <button style={sx.btn("ghost")} onClick={onCancel}>Cancel</button>
        <button style={{ ...sx.btn("primary"), opacity: allDone ? 1 : 0.5 }} disabled={!allDone} onClick={() => onComplete(items, attendees, photos)}>
          {allDone ? "Complete checklist" : `${items.length - answered} item(s) remaining`}
        </button>
      </div>
    </div>
  );
}

// ── Results / report view ──────────────────────────────────────
function Results({ inspection, items, attendees, photos, onNew, onDashboard }) {
  const isSIF = inspection.type.id === "sif" || inspection.type.id === "lsc";
  const isTBT = inspection.type.id === "tbt";
  const pass = items.filter(i => i.status === "pass").length;
  const fail = items.filter(i => i.status === "fail").length;
  const na = items.filter(i => i.status === "na").length;
  const applicable = pass + fail;
  const score = applicable ? Math.round((pass / applicable) * 100) : 100;
  const tc = typeColor(inspection.type.id);

  const rating = isSIF && fail > 0 ? { label: "STOP WORK", color: T.red } :
    score >= 90 ? { label: "Excellent", color: T.mint } :
    score >= 75 ? { label: "Satisfactory", color: T.teal } :
    score >= 60 ? { label: "Needs Attention", color: T.yellow } :
    { label: "Critical", color: T.red };

  const failedItems = items.filter(i => i.status === "fail");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: T.text, fontFamily: F }}>{isTBT ? "Toolbox Talk Record" : "Checklist Report"}</div>
            <span style={badge(tc)}>{inspection.type.label}</span>
          </div>
          <div style={{ fontSize: 12, color: T.textDim, marginTop: 6, fontFamily: F }}>
            {[inspection.location || "No location", inspection.auditor || "No auditor", formatDateTime(inspection.startedAt)].join(" · ")}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={sx.btn("ghost")} onClick={() => window.print()}>Print / Export</button>
          <button style={sx.btn("secondary")} onClick={onDashboard}>Dashboard</button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr", gap: 10, marginBottom: 12 }}>
        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 14, color: T.textDim, fontWeight: 600, fontFamily: F }}>{isTBT ? "Coverage score" : "Compliance score"}</div>
              <div style={{ fontSize: 38, fontWeight: 800, color: rating.color, lineHeight: 1.1, fontFamily: F }}>{score}%</div>
              <span style={badge(rating.color, `${rating.color}18`)}>{rating.label}</span>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <NumberStat value={pass} label={isTBT ? "Covered" : "Pass"} color={T.mint} />
              <NumberStat value={fail} label={isTBT ? "Skipped" : "Fail"} color={T.red} />
              {!isSIF && <NumberStat value={na} label="N/A" color={T.textDim} />}
            </div>
          </div>
          {isSIF && fail > 0 && (
            <div style={{ marginTop: 10, borderRadius: 12, padding: 10, border: `1px solid rgba(248,113,113,.35)`, background: "rgba(248,113,113,.08)", color: T.red, fontSize: 12, fontFamily: F }}>
              🛑 Life-critical failures detected. Work should remain stopped until corrective actions are closed and controls re-verified.
            </div>
          )}
        </div>

        <div style={{ ...sx.card, padding: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 8, fontFamily: F }}>Smart insight</div>
          <div style={{ fontSize: 12, color: T.textDim, lineHeight: 1.45, fontFamily: F }}>
            {fail > 0
              ? `Primary opportunity: address ${failedItems.filter(i => i.risk === "high").length || fail} ${failedItems.some(i => i.risk === "high") ? "high-risk " : ""}failed checks first, then close medium/low items.`
              : "No failed checks recorded. Maintain verification quality and use notes/photos to strengthen evidence for future trend analysis."}
          </div>
          {isTBT && attendees.length > 0 && (
            <div style={{ marginTop: 10, fontSize: 12, color: T.text, fontFamily: F }}>
              <strong>{attendees.length}</strong> attendee(s) recorded.
            </div>
          )}
          {isTBT && photos.length > 0 && (
            <div style={{ marginTop: 4, fontSize: 12, color: T.text, fontFamily: F }}>
              <strong>{photos.length}</strong> photo(s) attached.
            </div>
          )}
        </div>
      </div>

      {failedItems.length > 0 && (
        <div style={{ ...sx.card, padding: 14, marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Corrective actions required</div>
          <div style={{ display: "grid", gap: 8 }}>
            {failedItems.map((item) => (
              <div key={item.id} style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, background: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                  <div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                      <span style={badge(T.red, "rgba(248,113,113,.12)")}>{isTBT ? "SKIPPED" : "FAIL"}</span>
                      <span style={badge(riskColor(item.risk), `${riskColor(item.risk)}16`)}>{item.risk}</span>
                      <span style={badge(tc, `${tc}12`)}>{item.category}</span>
                    </div>
                    <div style={{ fontSize: 13, color: T.text, fontFamily: F }}>{item.item}</div>
                    {item.note && <div style={{ marginTop: 6, fontSize: 12, color: T.textDim, fontFamily: F }}>Note: {item.note}</div>}
                    {(item.photos || []).length > 0 && (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(72px, 72px))", gap: 6, marginTop: 8 }}>
                        {(item.photos || []).slice(0, 6).map((p, idx) => (
                          <img key={idx} src={p.src} alt={p.name || `evidence-${idx + 1}`} style={{ width: 72, height: 54, objectFit: "cover", borderRadius: 8, border: `1px solid ${T.border}` }} />
                        ))}
                      </div>
                    )}
                    {item.aiAnalysis?.summary && <div style={{ marginTop: 6, fontSize: 11, color: T.textDim, fontFamily: F }}>AI: {item.aiAnalysis.summary}</div>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ ...sx.card, padding: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 800, color: T.text, marginBottom: 10, fontFamily: F }}>Full checklist</div>
        <div style={{ display: "grid", gap: 8 }}>
          {items.map((item) => (
            <div key={item.id} style={{ border: `1px solid ${T.border}`, borderRadius: 12, padding: 10, background: "#fff", display: "grid", gap: 8 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 12, color: T.textDim, marginBottom: 4, fontFamily: F }}>{item.category}</div>
                  <div style={{ fontSize: 13, color: T.text, fontFamily: F }}>{item.item}</div>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                  <span style={badge(riskColor(item.risk), `${riskColor(item.risk)}16`)}>{item.risk}</span>
                  <span style={badge(statusColor(item.status), `${statusColor(item.status)}16`)}>{item.status === "na" ? "N/A" : item.status.toUpperCase()}</span>
                </div>
              </div>
              {item.note && <div style={{ fontSize: 12, color: T.textDim, fontFamily: F }}>Note: {item.note}</div>}
              {(item.photos || []).length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 76px))", gap: 6 }}>
                  {(item.photos || []).slice(0, 8).map((p, idx) => (
                    <img key={idx} src={p.src} alt={p.name || `item-photo-${idx + 1}`} style={{ width: 76, height: 58, objectFit: "cover", borderRadius: 8, border: `1px solid ${T.border}` }} />
                  ))}
                </div>
              )}
              {item.aiAnalysis?.summary && <div style={{ fontSize: 11, color: T.textDim, fontFamily: F }}>AI summary: {item.aiAnalysis.summary}</div>}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
        <button style={sx.btn("ghost")} onClick={onDashboard}>Back to Dashboard</button>
        <button style={sx.btn("primary")} onClick={onNew}>Run Another Checklist</button>
      </div>
    </div>
  );
}

// ── Main App ───────────────────────────────────────────────────
export default function App() {
  const [route, setRoute] = useState("dashboard"); // dashboard | setup | studio | analytics | field | results
  const [customTemplates, setCustomTemplates] = useState([]);
  const [inspection, setInspection] = useState(null);
  const [finalData, setFinalData] = useState(null);
  const [history, setHistory] = useState(() => seedHistory());
  const [preselectedTypeId, setPreselectedTypeId] = useState(null);

  const allTypes = useMemo(() => [...BASE_TYPES, ...customTemplates], [customTemplates]);
  const dashboard = useMemo(() => computeDashboard(history), [history]);

  function startInspection(data) {
    setInspection(data);
    setFinalData(null);
    setRoute("field");
  }

  function completeInspection(items, attendees, photos) {
    const completedAt = new Date().toISOString();
    const pass = items.filter(i => i.status === "pass").length;
    const fail = items.filter(i => i.status === "fail").length;
    const score = pass + fail ? Math.round((pass / (pass + fail)) * 100) : 100;

    const record = {
      ...inspection,
      items,
      attendees,
      photos,
      completedAt,
      score,
      fail,
    };

    setFinalData(record);
    setHistory(prev => [record, ...prev]);
    setRoute("results");
  }

  function resetToSetup(selectedTypeId = null) {
    setInspection(null);
    setFinalData(null);
    setPreselectedTypeId(selectedTypeId);
    setRoute("setup");
  }

  function openCompletedRecord(record) {
    setInspection(record);
    setFinalData(record);
    setRoute("results");
  }

  return (
    <div style={{ minHeight: "100vh", background: T.appBg, color: T.text, fontFamily: F }}>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet" />

      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "18px 18px 28px" }}>
        {/* Header */}
        <div style={{ ...sx.card, padding: 14, marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ background: T.navy, color: "#fff", borderRadius: 12, padding: "8px 12px", fontWeight: 800, fontFamily: F }}>SafeCheck</div>
              <div style={{ color: T.textDim, fontSize: 13, fontFamily: F }}>Checklist platform · workflow builder · safety intelligence</div>
            </div>
            <Tabs active={route === "field" || route === "results" ? "dashboard" : route} setActive={(tab) => {
              if (tab === "dashboard") setRoute("dashboard");
              if (tab === "setup") setRoute("setup");
              if (tab === "studio") setRoute("studio");
              if (tab === "analytics") setRoute("analytics");
            }} />
          </div>
        </div>

        {/* Content */}
        {route === "dashboard" && (
          <DashboardHome
            dashboard={dashboard}
            onGoSetup={() => resetToSetup(preselectedTypeId)}
            onGoStudio={() => setRoute("studio")}
            onOpenAnalytics={() => setRoute("analytics")}
            onOpenRecord={openCompletedRecord}
          />
        )}

        {route === "analytics" && (
          <SmartDashboards dashboard={dashboard} onBackToDashboard={() => setRoute("dashboard")} />
        )}

        {route === "studio" && (
          <ChecklistStudio
            customTemplates={customTemplates}
            onSaveTemplate={(tpl) => {
              setCustomTemplates(prev => [tpl, ...prev.filter(p => p.label !== tpl.label)]);
            }}
            onRunTemplate={(tpl) => resetToSetup(tpl.id)}
          />
        )}

        {route === "setup" && (
          <Setup
            allTypes={allTypes}
            onCreate={startInspection}
            onOpenStudio={() => setRoute("studio")}
            preselectedTypeId={preselectedTypeId}
          />
        )}

        {route === "field" && inspection && (
          <Inspection
            inspection={inspection}
            onComplete={completeInspection}
            onCancel={() => setRoute("setup")}
          />
        )}

        {route === "results" && inspection && finalData && (
          <Results
            inspection={inspection}
            items={finalData.items}
            attendees={finalData.attendees || []}
            photos={finalData.photos || []}
            onNew={() => resetToSetup(inspection.type?.id || null)}
            onDashboard={() => setRoute("dashboard")}
          />
        )}
      </div>
    </div>
  );
}

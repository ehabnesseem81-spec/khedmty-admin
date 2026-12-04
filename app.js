import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, query, orderBy, limit, Timestamp, getCountFromServer, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

const MAIN = "main";
const QS = new URLSearchParams(location.search);
const DEMO = QS.has("demo");
const DAY = 86400000;

let auth = null, db = null;
if (!DEMO) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

const S = {
  tab: "overview",
  churches: [],
  users: {},     // cid -> [user]
  audit: {},     // cid -> [entry]
  counts: {},    // cid -> {members, visits, sessions}
  seenAt: null,
  ownerEmail: null,
  loadError: "",
  busy: false,
};

/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (v instanceof Timestamp) return v.toDate();
  if (typeof v === "object" && typeof v.seconds === "number") return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}
const dfmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", year: "numeric" });
const dtfmt = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const fd = (d) => (d ? dfmt.format(d) : "—");
const fdt = (d) => (d ? dtfmt.format(d) : "—");

function daysLeft(c) {
  const d = toDate(c.expiresAt);
  if (!d) return null;
  return Math.ceil((d.getTime() - Date.now()) / DAY);
}
function st(c) {
  if (c.id === MAIN) return "main";
  if (c.status === "suspended") return "suspended";
  if (c.status === "pending") return "pending";
  const d = daysLeft(c);
  if (d !== null && d < 0) return "expired";
  return "active";
}
const ST_LABEL = { main: "الكنيسة الأساسية", active: "مفعّلة", pending: "منتظرة التفعيل", suspended: "موقوفة", expired: "منتهية" };
const ST_CHIP = { main: "info", active: "ok", pending: "gold", suspended: "bad", expired: "bad" };
function churchName(cid) {
  const c = S.churches.find((x) => x.id === cid);
  if (c) return c.name || (cid === MAIN ? "الكنيسة الأساسية" : cid);
  return cid === MAIN ? "الكنيسة الأساسية" : cid;
}
const ROLE_LABEL = { servant: "خادم", secretary: "أمين خدمة", admin: "مسؤول", priest: "كاهن" };
function toast(msg, bad) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
function addMonths(base, n) {
  const d = new Date(base.getTime());
  const day = d.getDate();
  d.setMonth(d.getMonth() + n);
  if (d.getDate() < day) d.setDate(0);
  return d;
}

/* ---------------- demo data (معاينة بدون تسجيل دخول) ---------------- */
function loadDemo() {
  const now = Date.now();
  const iso = (d) => new Date(d);
  S.churches = [
    { id: MAIN, name: "كنيسة الطور", status: "active", location: "الطور" },
    { id: "c1", name: "كنيسة مار جرجس — الإسماعيلية", location: "الإسماعيلية", ownerName: "م. مينا فؤاد", ownerPhone: "0100 111 2233", code: "A7K2Q9", status: "active", expiresAt: iso(now + 18 * DAY), createdAt: iso(now - 120 * DAY) },
    { id: "c2", name: "كنيسة السيدة العذراء — المنيا", location: "المنيا", ownerName: "أ. بيتر سمير", ownerPhone: "0100 222 3344", code: "B3M8T5", status: "active", expiresAt: iso(now + 4 * DAY), createdAt: iso(now - 60 * DAY) },
    { id: "c3", name: "كنيسة الأنبا أنطونيوس — القاهرة", location: "القاهرة", ownerName: "أ. شنودة راضي", ownerPhone: "0100 333 4455", code: "C9X4L1", status: "pending", expiresAt: null, createdAt: iso(now - 2 * DAY) },
    { id: "c4", name: "كنيسة الشهيد مار مينا — الإسكندرية", location: "الإسكندرية", ownerName: "أ. كيرلس نبيل", ownerPhone: "0100 444 5566", code: "D5P7W2", status: "suspended", expiresAt: iso(now - 12 * DAY), createdAt: iso(now - 200 * DAY) },
  ];
  S.users = {
    c1: [
      { uid: "u11", name: "م. مينا فؤاد", phone: "0100 111 2233", status: "approved", role: "admin", createdAt: iso(now - 120 * DAY) },
      { uid: "u12", name: "أ. ماريان سامي", phone: "0100 555 8899", status: "approved", role: "servant", createdAt: iso(now - 30 * DAY) },
      { uid: "u13", name: "أ. بيشوي عماد", phone: "0100 666 9900", status: "pending", role: "servant", createdAt: iso(now - 6 * 3600000) },
    ],
    c2: [
      { uid: "u21", name: "أ. بيتر سمير", phone: "0100 222 3344", status: "approved", role: "admin", createdAt: iso(now - 60 * DAY) },
      { uid: "u22", name: "أ. فيبي مجدي", phone: "0100 777 1122", status: "approved", role: "secretary", createdAt: iso(now - 20 * DAY) },
      { uid: "u23", name: "أ. أندرو رامي", phone: "0100 888 2233", status: "pending", role: "servant", createdAt: iso(now - 26 * 3600000) },
      { uid: "u24", name: "أ. مارينا نبيل", phone: "0100 999 3344", status: "pending", role: "servant", createdAt: iso(now - 2 * DAY) },
    ],
    c3: [{ uid: "u31", name: "أ. شنودة راضي", phone: "0100 333 4455", status: "approved", role: "admin", createdAt: iso(now - 2 * DAY) }],
    c4: [{ uid: "u41", name: "أ. كيرلس نبيل", phone: "0100 444 5566", status: "approved", role: "admin", createdAt: iso(now - 200 * DAY) }],
  };
  S.audit = {
    [MAIN]: [
      { actorName: "أ. مينا فؤاد", action: "إضافة خادم", targetName: "أ. مريم صفوت", at: iso(now - 3 * 3600000) },
      { actorName: "أ. مينا فؤاد", action: "قبول طلب تسجيل", targetName: "أ. بيشوي عماد", at: iso(now - 8 * 3600000) },
    ],
    c1: [
      { actorName: "م. مينا فؤاد", action: "تعيين أمين خدمة", targetName: "أ. ماريان سامي", at: iso(now - 5 * 3600000) },
      { actorName: "م. مينا فؤاد", action: "إضافة خدمة", targetName: "ابتدائي", at: iso(now - 2 * DAY) },
    ],
    c2: [
      { actorName: "أ. بيتر سمير", action: "قبول طلب تسجيل", targetName: "أ. أندرو رامي", at: iso(now - 20 * 3600000) },
      { actorName: "أ. بيتر سمير", action: "حذف حساب خادم", targetName: "أ. هالة سمير", at: iso(now - 3 * DAY) },
    ],
    c3: [],
    c4: [{ actorName: "أ. كيرلس نبيل", action: "تعديل اسم خدمة", targetName: "ثانوي ← ثانوي بنين", at: iso(now - 20 * DAY) }],
  };
  S.counts = {
    c1: { members: 148, visits: 412, sessions: 36 },
    c2: { members: 96, visits: 233, sessions: 22 },
    c3: { members: 0, visits: 0, sessions: 0 },
    c4: { members: 64, visits: 120, sessions: 14 },
  };
  S.seenAt = new Date(now - 12 * 3600000);
  S.ownerEmail = "demo@owner";
  return Promise.resolve();
}

/* ---------------- live loaders ---------------- */
async function loadUsers(cid) {
  try {
    const s = await getDocs(collection(db, "churches", cid, "users"));
    return s.docs.map((d) => ({ uid: d.id, ...d.data() }));
  } catch (e) { return []; }
}
function auditCol(cid) {
  return cid === MAIN
    ? collection(db, "khedmaty", "data", "audit")
    : collection(db, "churches", cid, "store", "data", "audit");
}
async function loadAudit(cid) {
  try {
    const s = await getDocs(query(auditCol(cid), orderBy("at", "desc"), limit(40)));
    return s.docs.map((d) => d.data());
  } catch (e) { return []; }
}
async function loadCounts(cid) {
  const out = {};
  for (const coll of ["members", "visits", "sessions"]) {
    try {
      const c = await getCountFromServer(collection(db, "churches", cid, "store", "data", coll));
      out[coll] = c.data().count;
    } catch (e) { out[coll] = null; }
  }
  return out;
}
async function loadLive() {
  S.loadError = "";
  const snap = await getDocs(collection(db, "churches"));
  S.churches = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!S.churches.some((c) => c.id === MAIN)) S.churches.unshift({ id: MAIN, name: "الكنيسة الأساسية", status: "active" });
  S.churches.sort((a, b) => (a.id === MAIN ? -1 : b.id === MAIN ? 1 : String(a.name || "").localeCompare(String(b.name || ""), "ar")));
  try {
    const o = await getDoc(doc(db, "config", "owner"));
    S.ownerEmail = o.exists() ? String(o.data().email || "") : "";
  } catch (e) { S.ownerEmail = null; }
  try {
    const s = await getDoc(doc(db, "ownerSeen", auth.currentUser.uid));
    S.seenAt = s.exists() ? toDate(s.data().lastSeenAt) : null;
  } catch (e) { S.seenAt = null; }
  const extras = S.churches.filter((c) => c.id !== MAIN);
  await Promise.all(extras.map(async (c) => {
    const [u, a, n] = await Promise.all([loadUsers(c.id), loadAudit(c.id), loadCounts(c.id)]);
    S.users[c.id] = u; S.audit[c.id] = a; S.counts[c.id] = n;
  }));
  S.audit[MAIN] = await loadAudit(MAIN);
}

/* ---------------- derived ---------------- */
function pendingJoins() {
  const out = [];
  for (const cid of Object.keys(S.users)) {
    for (const u of S.users[cid]) if ((u.status || "pending") === "pending") out.push({ cid, ...u });
  }
  return out.sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
}
function feed() {
  const items = [];
  for (const c of S.churches) {
    for (const a of S.audit[c.id] || []) {
      items.push({ kind: "audit", cid: c.id, church: c.name, at: toDate(a.at), actor: a.actorName || "", action: a.action || "", target: a.targetName || "" });
    }
  }
  for (const j of pendingJoins()) {
    items.push({ kind: "join", cid: j.cid, church: churchName(j.cid), at: toDate(j.createdAt), name: j.name, phone: j.phone });
  }
  items.sort((a, b) => (b.at?.getTime() || 0) - (a.at?.getTime() || 0));
  return items;
}
function standingAlerts() {
  const out = [];
  for (const c of S.churches) {
    if (c.id === MAIN) continue;
    const s = st(c);
    if (s === "pending") out.push({ type: "pendingChurch", cid: c.id, text: `كنيسة منتظرة التفعيل: ${c.name}` });
    const d = daysLeft(c);
    if (s === "active" && d !== null && d <= 7) out.push({ type: "expiring", cid: c.id, days: d, text: `اشتراك ${c.name} ${d <= 0 ? "انتهى" : `هينتهي خلال ${d} يوم`}` });
    if (s === "expired") out.push({ type: "expired", cid: c.id, days: d, text: `اشتراك ${c.name} انتهى — محتاج تجديد` });
  }
  return out;
}
function unreadCount() {
  const seen = S.seenAt ? S.seenAt.getTime() : Date.now() - DAY;
  const items = feed().filter((i) => i.at && i.at.getTime() > seen);
  return items.length + standingAlerts().length;
}
function totalServants() {
  let n = 0;
  for (const cid of Object.keys(S.users)) n += S.users[cid].filter((u) => (u.status || "") === "approved").length;
  return n;
}

/* ---------------- shell ---------------- */
const TABS = [
  ["overview", "نظرة عامة"],
  ["churches", "الكنائس"],
  ["subs", "الاشتراكات"],
  ["joins", "طلبات الدخول"],
  ["staff", "الخدام والأدوار"],
  ["activity", "النشاط"],
  ["log", "سجل العمليات"],
];
function renderShell() {
  $("tabs").innerHTML = TABS.map(([k, l]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("");
  $("tabs").querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; renderShell(); renderView(); window.scrollTo(0, 0); });
  const n = unreadCount();
  const b = $("bellBadge");
  b.textContent = n > 99 ? "99+" : String(n);
  b.classList.toggle("hidden", n === 0);
  $("whoami").textContent = S.ownerEmail ? S.ownerEmail : (DEMO ? "وضع معاينة" : "");
}

/* ---------------- views ---------------- */
function kpi(v, l, cls) { return `<div class="kpi ${cls || ""}"><div class="v">${v}</div><div class="l">${l}</div></div>`; }
function statusChip(c) { const s = st(c); return `<span class="chip ${ST_CHIP[s]}">${ST_LABEL[s]}</span>`; }
function churchActions(c) {
  const s = st(c);
  if (c.id === MAIN) return `<span class="chip info">بدون اشتراك</span>`;
  const btns = [];
  if (s === "pending") btns.push(`<button class="btn gold sm" data-act="activate" data-cid="${c.id}">تفعيل</button>`);
  if (s === "suspended" || s === "expired") btns.push(`<button class="btn gold sm" data-act="renew" data-m="1" data-cid="${c.id}">تجديد شهر</button>`);
  if (s === "active") btns.push(`<button class="btn ghost sm" data-act="renew" data-m="1" data-cid="${c.id}">+ شهر</button>`);
  if (s === "active") btns.push(`<button class="btn ghost sm" data-act="suspend" data-cid="${c.id}">إيقاف</button>`);
  return `<div class="actions">${btns.join("")}</div>`;
}

function viewOverview() {
  const active = S.churches.filter((c) => st(c) === "active").length;
  const pend = S.churches.filter((c) => st(c) === "pending").length;
  const expiring = S.churches.filter((c) => { const s = st(c); const d = daysLeft(c); return (s === "active" && d !== null && d <= 7) || s === "expired"; }).length;
  const joins = pendingJoins().length;
  const alerts = standingAlerts();
  const recent = feed().slice(0, 6);
  return `
  <div class="kpis">
    ${kpi(S.churches.length, "إجمالي الكنائس")}
    ${kpi(active, "كنائس مفعّلة", "ok")}
    ${kpi(expiring, "اشتراكات محتاجة تجديد", expiring ? "bad" : "")}
    ${kpi(pend, "كنائس منتظرة التفعيل", pend ? "gold" : "")}
    ${kpi(joins, "طلبات دخول منتظرة", joins ? "warn" : "")}
    ${kpi(totalServants(), "خدام مسجّلين")}
  </div>
  <div class="card">
    <h3>محتاج إجراء منك</h3>
    ${alerts.length ? alerts.map((a) => `
      <div class="row">
        <div class="main"><div class="nm">${esc(a.text)}</div><div class="meta">${esc(churchName(a.cid))}</div></div>
        <div class="actions">
          <button class="btn gold sm" data-act="${a.type === "pendingChurch" ? "activate" : "renew"}" data-m="1" data-cid="${a.cid}">${a.type === "pendingChurch" ? "تفعيل" : "تجديد شهر"}</button>
        </div>
      </div>`).join("") : `<div class="empty">مفيش حاجة محتاجة إجراء ✅</div>`}
  </div>
  <div class="card">
    <h3>آخر العمليات</h3>
    ${recent.length ? recent.map((i) => `
      <div class="row">
        <div class="main">
          <div class="nm">${i.kind === "join" ? `طلب دخول: ${esc(i.name)}` : `${esc(i.action)} — ${esc(i.target)}`}</div>
          <div class="meta">${esc(i.church)}${i.kind === "audit" && i.actor ? ` • ${esc(i.actor)}` : ""} • ${fdt(i.at)}</div>
        </div>
      </div>`).join("") : `<div class="empty">مفيش عمليات مسجلة لسه</div>`}
  </div>`;
}

function viewChurches() {
  return `
  <div class="sec-head"><h2>الكنائس</h2><span class="sub">${S.churches.length} كنيسة</span></div>
  <div class="card">
    <table>
      <thead><tr><th>الكنيسة</th><th>المكان</th><th>المسؤول</th><th>الكود</th><th>الحالة</th><th>الانتهاء</th><th></th></tr></thead>
      <tbody>
      ${S.churches.map((c) => `
        <tr>
          <td><strong>${esc(c.name || churchName(c.id))}</strong></td>
          <td>${esc(c.location || "—")}</td>
          <td>${esc(c.ownerName || "—")}<div class="meta mono">${esc(c.ownerPhone || "")}</div></td>
          <td>${c.id === MAIN ? "—" : `<span class="mono">${esc(c.code || "—")}</span>`}</td>
          <td>${statusChip(c)}</td>
          <td>${fd(toDate(c.expiresAt))}${daysLeft(c) !== null && c.id !== MAIN ? `<div class="meta">${daysLeft(c) >= 0 ? `باقي ${daysLeft(c)} يوم` : `متأخر ${Math.abs(daysLeft(c))} يوم`}</div>` : ""}</td>
          <td>${churchActions(c)}</td>
        </tr>`).join("")}
      </tbody>
    </table>
  </div>`;
}

function viewSubs() {
  const list = S.churches.filter((c) => c.id !== MAIN);
  const total = list.length;
  const okCount = list.filter((c) => st(c) === "active" && (daysLeft(c) ?? 999) > 7).length;
  return `
  <div class="sec-head"><h2>الاشتراكات</h2><span class="sub">${okCount} سارية من ${total}</span></div>
  ${list.map((c) => {
    const d = daysLeft(c);
    const s = st(c);
    const pct = d === null ? 0 : Math.max(0, Math.min(100, Math.round((d / 30) * 100)));
    return `
    <div class="card">
      <div class="row" style="border-bottom:0;padding-top:0">
        <div class="main">
          <div class="nm">${esc(c.name || churchName(c.id))} ${statusChip(c)}</div>
          <div class="meta">${esc(c.location || "")}${c.ownerName ? " • " + esc(c.ownerName) : ""} • ${esc(c.ownerPhone || "")}</div>
          <div class="meta">${d === null ? "مفيش تاريخ انتهاء" : d >= 0 ? `باقي ${d} يوم (حتى ${fd(toDate(c.expiresAt))})` : `انتهى من ${Math.abs(d)} يوم (${fd(toDate(c.expiresAt))})`}</div>
          <div class="bar"><i style="width:${s === "expired" ? 100 : pct}%;${s === "expired" ? "background:#b4382f" : ""}"></i></div>
        </div>
      </div>
      <div class="actions" style="justify-content:flex-start;margin-top:10px">
        ${s === "pending" ? `<button class="btn gold sm" data-act="activate" data-cid="${c.id}">تفعيل لمدة شهر</button>` : `<button class="btn gold sm" data-act="renew" data-m="1" data-cid="${c.id}">+ شهر</button>`}
        <button class="btn ghost sm" data-act="renew" data-m="3" data-cid="${c.id}">+ ٣ شهور</button>
        <button class="btn ghost sm" data-act="renew" data-m="12" data-cid="${c.id}">+ سنة</button>
        ${s === "active" ? `<button class="btn ghost sm" data-act="suspend" data-cid="${c.id}">إيقاف</button>` : ""}
      </div>
    </div>`;
  }).join("") || `<div class="card"><div class="empty">مفيش كنائس مسجلة غير الأساسية</div></div>`}`;
}

function viewJoins() {
  const joins = pendingJoins();
  const byChurch = {};
  for (const j of joins) (byChurch[j.cid] = byChurch[j.cid] || []).push(j);
  return `
  <div class="sec-head"><h2>طلبات الدخول</h2><span class="sub">${joins.length} طلب منتظر</span></div>
  <div class="note">الموافقة والرفض من مسؤول كل كنيسة جوه التطبيق. اللوحة هنا للعرض والمتابعة بس.</div>
  ${Object.keys(byChurch).length ? Object.keys(byChurch).map((cid) => `
    <div class="card">
      <h3>${esc(churchName(cid))}</h3>
      ${byChurch[cid].map((j) => `
        <div class="row">
          <div class="main">
            <div class="nm">${esc(j.name || "بدون اسم")}</div>
            <div class="meta mono">${esc(j.phone || "")}</div>
          </div>
          <div class="meta" style="text-align:left">${fdt(toDate(j.createdAt))}</div>
        </div>`).join("")}
    </div>`).join("") : `<div class="card"><div class="empty">مفيش طلبات دخول منتظرة ✅</div></div>`}`;
}

function viewStaff() {
  const extras = S.churches.filter((c) => c.id !== MAIN);
  return `
  <div class="sec-head"><h2>الخدام والأدوار</h2><span class="sub">${totalServants()} خادم مقبول</span></div>
  ${extras.map((c) => {
    const users = (S.users[c.id] || []).filter((u) => (u.status || "") === "approved");
    const counts = {};
    for (const u of users) counts[u.role || "servant"] = (counts[u.role || "servant"] || 0) + 1;
    return `
    <div class="card">
      <div class="row" style="border-bottom:0;padding-top:0">
        <div class="main">
          <div class="nm">${esc(c.name || churchName(c.id))}</div>
          <div class="meta">${Object.keys(ROLE_LABEL).map((r) => counts[r] ? `<span class="chip info" style="margin-inline-end:6px">${ROLE_LABEL[r]}: ${counts[r]}</span>` : "").join("") || "مفيش خدام لسه"}</div>
        </div>
      </div>
      ${users.length ? `<details><summary style="font-size:12px;color:#66768a;cursor:pointer;margin-top:6px">عرض الأسماء (${users.length})</summary>
        ${users.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar")).map((u) => `
          <div class="row">
            <div class="main"><div class="nm">${esc(u.name || "بدون اسم")}</div><div class="meta mono">${esc(u.phone || "")}</div></div>
            <span class="chip ${u.role === "servant" ? "info" : "gold"}">${ROLE_LABEL[u.role] || esc(u.role || "خادم")}</span>
          </div>`).join("")}
      </details>` : ""}
    </div>`;
  }).join("")}
  <div class="card"><div class="meta">الكنيسة الأساسية بتُدار من التطبيق مباشرة.</div></div>`;
}

function viewActivity() {
  const extras = S.churches.filter((c) => c.id !== MAIN);
  return `
  <div class="sec-head"><h2>النشاط</h2><span class="sub">أرقام فقط — بدون بيانات المخدومين</span></div>
  <div class="kpis">
    ${extras.map((c) => {
      const n = S.counts[c.id] || {};
      return `<div class="kpi">
        <div class="v">${n.members == null ? "—" : n.members}</div>
        <div class="l">مخدومين — ${esc(c.name || c.id)}</div>
        <div class="meta" style="font-size:11px;margin-top:6px">افتقادات: ${n.visits == null ? "—" : n.visits} • اجتماعات: ${n.sessions == null ? "—" : n.sessions}</div>
      </div>`;
    }).join("")}
  </div>
  <div class="card">
    <h3>سجل الدخول</h3>
    <div class="meta">هيظهر هنا بعد تحديث التطبيق (آخر دخول لكل خادم وعدد الدخولات). التطبيق لسه مش بيسجل الدخول، والإصدار الجاي هيبدأ يسجّله.</div>
  </div>`;
}

function viewLog() {
  const items = feed().filter((i) => i.kind === "audit");
  return `
  <div class="sec-head"><h2>سجل العمليات</h2><span class="sub">آخر ${items.length} عملية</span></div>
  <div class="card">
    ${items.length ? `<table><thead><tr><th>الوقت</th><th>الكنيسة</th><th>اللي عمله</th><th>العملية</th><th>على مين</th></tr></thead><tbody>
      ${items.map((i) => `<tr><td style="white-space:nowrap">${fdt(i.at)}</td><td>${esc(i.church)}</td><td>${esc(i.actor)}</td><td>${esc(i.action)}</td><td>${esc(i.target)}</td></tr>`).join("")}
    </tbody></table>` : `<div class="empty">مفيش عمليات مسجلة</div>`}
  </div>`;
}

function renderView() {
  const v = { overview: viewOverview, churches: viewChurches, subs: viewSubs, joins: viewJoins, staff: viewStaff, activity: viewActivity, log: viewLog }[S.tab];
  $("view").innerHTML = v();
}

/* ---------------- bell sheet ---------------- */
function openBell() {
  const seen = S.seenAt ? S.seenAt.getTime() : Date.now() - DAY;
  const items = feed().slice(0, 40);
  const alerts = standingAlerts();
  const html = `
  <div class="sheet-bg" id="sheetBg">
    <div class="sheet" id="sheet">
      <div class="sheet-head">
        <h3>الإشعارات</h3>
        <div style="display:flex;gap:6px">
          <button class="btn ghost sm" id="markRead">تم الاطلاع</button>
          <button class="btn ghost sm" id="closeSheet">إغلاق</button>
        </div>
      </div>
      ${alerts.length ? `<div style="font-size:12px;color:#66768a;margin:6px 2px">محتاج إجراء</div>` : ""}
      ${alerts.map((a) => `<div class="item"><div class="dot" style="background:#b4382f"></div><div><div class="t">${esc(a.text)}</div>
        <div class="s"><button class="btn gold sm" style="margin-top:6px" data-act="${a.type === "pendingChurch" ? "activate" : "renew"}" data-m="1" data-cid="${a.cid}">${a.type === "pendingChurch" ? "تفعيل" : "تجديد شهر"}</button></div></div></div>`).join("")}
      <div style="font-size:12px;color:#66768a;margin:12px 2px 6px">آخر الأحداث</div>
      ${items.length ? items.map((i) => {
        const unread = i.at && i.at.getTime() > seen;
        return `<div class="item ${unread ? "" : "read"}"><div class="dot"></div><div>
          <div class="t">${i.kind === "join" ? `طلب دخول: ${esc(i.name)}` : `${esc(i.action)} — ${esc(i.target)}`}</div>
          <div class="s">${esc(i.church)}${i.kind === "audit" && i.actor ? ` • ${esc(i.actor)}` : ""} • ${fdt(i.at)}</div>
        </div></div>`;
      }).join("") : `<div class="empty">مفيش أحداث لسه</div>`}
    </div>
  </div>`;
  $("sheetHost").innerHTML = html;
  $("closeSheet").onclick = () => { $("sheetHost").innerHTML = ""; };
  $("sheetBg").onclick = (e) => { if (e.target.id === "sheetBg") $("sheetHost").innerHTML = ""; };
  $("markRead").onclick = async () => {
    const now = new Date();
    if (!DEMO) {
      try {
        await setDoc(doc(db, "ownerSeen", auth.currentUser.uid), { lastSeenAt: serverTimestamp() }, { merge: true });
      } catch (e) { toast("مقدرتش أحفظ حالة الاطلاع", true); return; }
    }
    S.seenAt = now;
    $("sheetHost").innerHTML = "";
    renderShell();
    toast("تم");
  };
  $("sheetHost").querySelectorAll("[data-act]").forEach((b) => b.onclick = () => act(b.dataset.act, b.dataset.cid, Number(b.dataset.m || 1)));
}

/* ---------------- actions ---------------- */
async function act(kind, cid, months) {
  const c = S.churches.find((x) => x.id === cid);
  if (!c) return;
  const name = c.name || churchName(cid);
  if (kind === "activate" || kind === "renew") {
    const base = kind === "activate" ? new Date() : (() => { const d = toDate(c.expiresAt); return d && d > new Date() ? d : new Date(); })();
    const until = addMonths(base, months || 1);
    if (!confirm(`${kind === "activate" ? "تفعيل" : "تجديد"} «${name}» لحد ${fd(until)}؟`)) return;
    if (DEMO) { toast("وضع المعاينة: مفيش حفظ"); return; }
    try {
      await updateDoc(doc(db, "churches", cid), { status: "active", expiresAt: Timestamp.fromDate(until) });
      c.status = "active"; c.expiresAt = until;
      toast(`تم ${kind === "activate" ? "التفعيل" : "التجديد"} لحد ${fd(until)}`);
      renderShell(); renderView();
    } catch (e) { toast("فشل الحفظ: " + (e.code || e.message), true); }
  } else if (kind === "suspend") {
    if (!confirm(`إيقاف «${name}»؟ التطبيق هيقف عن العمل عندهم لحد ما ترجّعها.`)) return;
    if (DEMO) { toast("وضع المعاينة: مفيش حفظ"); return; }
    try {
      await updateDoc(doc(db, "churches", cid), { status: "suspended" });
      c.status = "suspended";
      toast("تم الإيقاف");
      renderShell(); renderView();
    } catch (e) { toast("فشل الحفظ: " + (e.code || e.message), true); }
  }
}

/* ---------------- auth ---------------- */
const AUTH_ERR = {
  "auth/invalid-credential": "الإيميل أو الباسورد غلط",
  "auth/invalid-login-credentials": "الإيميل أو الباسورد غلط",
  "auth/wrong-password": "الباسورد غلط",
  "auth/user-not-found": "مفيش حساب بالإيميل ده",
  "auth/too-many-requests": "محاولات كتير — استنى شوية وجرب تاني",
  "auth/network-request-failed": "مشكلة في الشبكة — جرب تاني",
  "auth/unauthorized-domain": "اللينك ده مش مصرح بيه في Firebase (Authentication ← Settings ← Authorized domains)",
  "auth/operation-not-allowed": "تسجيل الدخول بالإيميل مش مفعّل في Firebase",
};
function showLoginErr(msg) {
  const e = $("loginErr");
  e.textContent = msg;
  e.classList.remove("hidden");
}
function showLogin() {
  $("app").classList.add("hidden");
  $("login").classList.remove("hidden");
}
function showApp() {
  $("login").classList.add("hidden");
  $("app").classList.remove("hidden");
}
async function boot() {
  showApp();
  renderShell();
  $("view").innerHTML = `<div class="card"><div class="empty">جاري التحميل…</div></div>`;
  if (!DEMO) {
    try {
      const o = await getDoc(doc(db, "config", "owner"));
      S.ownerEmail = o.exists() ? String(o.data().email || "") : "";
    } catch (e) { S.ownerEmail = null; }
    const email = (auth.currentUser?.email || "").toLowerCase();
    if (S.ownerEmail === "") {
      $("view").innerHTML = `<div class="card"><div class="note">الحساب ده داخل، بس لسه مش متسجل كمالك. محتاج في Firebase Console:
        <br>1) مستند <code>config/owner</code> فيه حقل <code>email</code> = إيميلك.
        <br>2) نشر قواعد الأمان الجديدة (v3.23).
        <br>بعدها اعمل تحديث للصفحة.</div></div>`;
      return;
    }
    if (S.ownerEmail && S.ownerEmail.toLowerCase() !== email) {
      showLoginErr("الحساب ده مش حساب المالك");
      await signOut(auth);
      showLogin();
      return;
    }
  }
  try {
    if (DEMO) await loadDemo(); else await loadLive();
  } catch (e) {
    S.loadError = e.code || e.message || String(e);
    $("view").innerHTML = `<div class="card"><div class="err">مقدرتش أقرا البيانات: ${esc(S.loadError)}<br>لو الرسالة permission-denied يبقى الحساب ده مش مسجل كمالك في <code>config/owner</code>، أو القواعد الجديدة لسه منتشرتش.</div></div>`;
    return;
  }
  renderShell();
  renderView();
}

/* ---------------- wiring ---------------- */
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  $("loginErr").classList.add("hidden");
  const btn = $("loginBtn");
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("pass").value);
  } catch (err) {
    showLoginErr(AUTH_ERR[err.code] || "مشكلة في الدخول: " + (err.code || err.message));
  } finally { btn.disabled = false; }
};
$("bellBtn").onclick = openBell;
$("outBtn").onclick = async () => {
  if (DEMO) { location.href = location.pathname; return; }
  if (confirm("خروج من اللوحة؟")) await signOut(auth);
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && $("app").contains(b)) act(b.dataset.act, b.dataset.cid, Number(b.dataset.m || 1));
});

if (DEMO) {
  if (QS.get("tab")) S.tab = QS.get("tab");
  boot().then(() => { if (QS.has("bell")) openBell(); });
} else {
  onAuthStateChanged(auth, (user) => {
    if (!user) { showLogin(); return; }
    boot();
  });
}

const carousel = document.querySelector("#tank-carousel");
const track = document.querySelector("#tank-track");
const cards = [...document.querySelectorAll(".tank-card")];
const dots = [...document.querySelectorAll(".dot")];
const currentNumber = document.querySelector("#current-number");
const toast = document.querySelector("#toast");
const recordStorageKey = "aquma-journal-records-v1";
let selectedTank = 0;
let toastTimer;
let touchStartX = null;
let ignoreNextCardClick = false;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2300);
}

function getSavedRecords() {
  try {
    const records = JSON.parse(localStorage.getItem(recordStorageKey) || "[]");
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function saveRecords(records) {
  try {
    localStorage.setItem(recordStorageKey, JSON.stringify(records));
  } catch {
    showToast("保存できませんでした。ブラウザの保存領域をご確認ください");
  }
}

function addJournalRow(record, prepend = true) {
  const icons = { water: ["◉", "water-icon"], feed: ["✳", "feed-icon"], test: ["⌁", "note-icon"], note: ["↗", "note-icon"] };
  const [symbol, iconClass] = icons[record.type] || icons.note;
  const row = document.createElement("article");
  row.className = "journal-row saved-row";
  const icon = document.createElement("span");
  icon.className = `journal-icon ${iconClass}`;
  icon.textContent = symbol;
  const copy = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = record.title;
  const description = document.createElement("span");
  description.textContent = `${record.tank} · ${record.detail || "記録を追加しました"}`;
  copy.append(title, description);
  const time = document.createElement("time");
  time.textContent = record.time;
  const check = document.createElement("i");
  check.className = "done";
  check.textContent = "✓";
  row.append(icon, copy, time, check);
  document.querySelector("#record-list")[prepend ? "prepend" : "append"](row);
}

function renderComposer() {
  const host = document.querySelector("#journal-composer");
  if (host.firstElementChild) {
    host.replaceChildren();
    document.querySelector("#add-record").setAttribute("aria-expanded", "false");
    return;
  }

  const form = document.createElement("form");
  form.className = "record-composer";
  form.innerHTML = `<label class="composer-field"><span>記録の種類</span><select name="type"><option value="water">水換え</option><option value="feed">餌やり</option><option value="test">水質測定</option><option value="note">メモ</option></select></label><label class="composer-field"><span>水槽</span><select name="tank"><option>水草の森</option><option>ひかりの小川</option><option>蒼のベタ水槽</option></select></label><label class="composer-field composer-detail"><span>内容</span><input name="detail" maxlength="60" placeholder="例：全体の1/3を水換え" required /></label><div class="composer-actions"><button type="button" class="composer-cancel">キャンセル</button><button class="composer-submit" type="submit">保存する</button></div>`;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const now = new Date();
    const type = String(values.get("type"));
    const labels = { water: "水換え", feed: "餌やり", test: "水質測定", note: "メモ" };
    const record = {
      id: `${now.getTime()}`,
      day: now.toLocaleDateString("sv-SE"),
      time: now.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false }),
      type,
      title: labels[type] || "記録",
      tank: String(values.get("tank")),
      detail: String(values.get("detail")).trim(),
    };
    addJournalRow(record);
    saveRecords([...getSavedRecords(), record]);
    host.replaceChildren();
    document.querySelector("#add-record").setAttribute("aria-expanded", "false");
    showToast("記録を保存しました");
  });
  form.querySelector(".composer-cancel").addEventListener("click", () => {
    host.replaceChildren();
    document.querySelector("#add-record").setAttribute("aria-expanded", "false");
  });
  host.append(form);
  document.querySelector("#add-record").setAttribute("aria-expanded", "true");
  form.querySelector("input").focus();
}

function initializeJournal() {
  const today = new Date();
  const dateLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(today).toUpperCase();
  document.querySelector("#calendar-date").textContent = dateLabel;
  const todayKey = today.toLocaleDateString("sv-SE");
  getSavedRecords().filter((record) => record.day === todayKey).forEach((record) => addJournalRow(record, false));
}

function selectTank(index) {
  selectedTank = (index + cards.length) % cards.length;
  const card = cards[selectedTank];
  const gap = Number.parseFloat(getComputedStyle(track).columnGap) || 0;
  const offset = (carousel.clientWidth - card.offsetWidth) / 2 - selectedTank * (card.offsetWidth + gap);

  track.style.transform = `translateX(${offset}px)`;
  cards.forEach((item, itemIndex) => {
    const active = itemIndex === selectedTank;
    item.classList.toggle("active", active);
    item.setAttribute("aria-hidden", String(!active));
    item.tabIndex = active ? 0 : -1;
  });
  dots.forEach((dot, dotIndex) => {
    const active = dotIndex === selectedTank;
    dot.classList.toggle("active", active);
    if (active) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
  currentNumber.textContent = String(selectedTank + 1).padStart(2, "0");
}

document.querySelector("#prev-tank").addEventListener("click", () => selectTank(selectedTank - 1));
document.querySelector("#next-tank").addEventListener("click", () => selectTank(selectedTank + 1));
dots.forEach((dot, index) => dot.addEventListener("click", () => selectTank(index)));
cards.forEach((card, index) => card.addEventListener("click", (event) => {
  if (ignoreNextCardClick) {
    event.preventDefault();
    ignoreNextCardClick = false;
    return;
  }
  selectTank(index);
}));

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
  if (event.key === "ArrowRight") {
    event.preventDefault();
    selectTank(selectedTank + 1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    selectTank(selectedTank - 1);
  }
});

carousel.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch") touchStartX = event.clientX;
});
carousel.addEventListener("pointerup", (event) => {
  if (touchStartX === null) return;
  const delta = event.clientX - touchStartX;
  if (Math.abs(delta) > 45) {
    selectTank(selectedTank + (delta < 0 ? 1 : -1));
    ignoreNextCardClick = true;
    window.setTimeout(() => { ignoreNextCardClick = false; }, 350);
  }
  touchStartX = null;
});
carousel.addEventListener("pointercancel", () => { touchStartX = null; });
window.addEventListener("resize", () => selectTank(selectedTank));

document.querySelector("#add-tank").addEventListener("click", () => showToast("水槽の追加画面は次のステップで制作します"));
document.querySelector("#add-record").addEventListener("click", renderComposer);

document.querySelectorAll(".side-nav a, .mobile-nav a").forEach((link) => {
  link.addEventListener("click", (event) => {
    const target = link.getAttribute("href");
    if (["#home", "#tanks", "#records", "#ai"].includes(target)) {
      document.querySelectorAll(".side-nav a, .mobile-nav a").forEach((item) => {
        item.classList.remove("active", "selected");
        item.removeAttribute("aria-current");
      });
      document.querySelectorAll(`.side-nav a[href="${target}"], .mobile-nav a[href="${target}"]`).forEach((item) => {
        item.classList.add(item.closest(".mobile-nav") ? "selected" : "active");
        item.setAttribute("aria-current", "page");
      });
    } else {
      event.preventDefault();
      showToast("この画面は順番に制作していきます");
    }
  });
});

initializeJournal();
selectTank(0);

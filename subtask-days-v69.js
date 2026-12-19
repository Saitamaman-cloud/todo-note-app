(function () {
  "use strict";

  const labels = { todo: "未着手", doing: "対応中", done: "完了" };
  const maxDays = 365;
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  };
  // Civil dates come from the local clock. UTC arithmetic avoids 23/25-hour days.
  const serial = date => Date.parse(date + "T00:00:00Z") / 86400000;
  const dateAt = (start, i) => new Date((serial(start) + i) * 86400000).toISOString().slice(0, 10);
  const shortDate = date => Number(date.slice(5, 7)) + "/" + Number(date.slice(8, 10));
  const validDate = date => typeof date === "string" && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(serial(date)) && dateAt(date, 0) === date;
  const validDays = n => Number.isInteger(n) && n >= 1 && n <= maxDays;
  const indices = days => Array.from({ length: days }, (_, i) => i);

  function normalize(item, checks) {
    const days = validDays(item.days) ? item.days : 1;
    const completedDays = days > 1 && Array.isArray(item.completedDays)
      ? Array.from(new Set(item.completedDays.filter(i => Number.isInteger(i) && i >= 0 && i < days))).sort((a,b) => a - b)
      : [];
    const legacy = Array.isArray(item.legacyChecks) ? item.legacyChecks :
      (!Object.hasOwn(labels, item.status) && Array.isArray(item.checks) && checks.some(Boolean) ? checks : null);
    const legacyDone = (!Array.isArray(item.checks) && item.done === true) || checks.every(Boolean);
    let status = Object.hasOwn(labels, item.status) ? item.status :
      legacyDone ? "done" : checks.some(Boolean) ? "doing" : "todo";
    if (days > 1) {
      status = completedDays.length === days ? "done" :
        completedDays.length || status === "doing" ? "doing" : "todo";
    }
    return {
      days, status, completedDays,
      ...(days > 1 && status === "done" && Number.isInteger(item.lastActiveDay)
        ? { lastActiveDay: item.lastActiveDay } : {}),
      ...(days > 1 && validDate(item.startDate) ? { startDate: item.startDate } : {}),
      ...(legacy ? { legacyChecks: [0,1,2].map(i => legacy[i] === true) } : {}),
    };
  }

  // Day numbers are offsets from the parent date, including after a move or copy.
  function startFor(owner, item) {
    return validDate(owner.date) ? owner.date : item.startDate || today();
  }

  function info(owner, item, date = today()) {
    const start = startFor(owner, item);
    const index = serial(date) - serial(start);
    const due = index >= 0 && index < item.days;
    const checked = item.completedDays.includes(index);
    const missed = Math.max(0, Math.min(index, item.days)) - item.completedDays.filter(i => i < index).length;
    return { start, index, due, checked, missed, remaining: item.days - item.completedDays.length };
  }

  function signature(owner, item) {
    return JSON.stringify([owner.date, item.startDate, item.title, item.status, item.days, item.completedDays]);
  }

  function apply(owner, item, change) {
    const previouslyDone = item.status === "done";
    const oldDays = item.days;
    if (change.action === "today") {
      const date = today();
      const current = info(owner, item, date);
      if (change.date !== date || current.start !== change.start || item.days < 2 || !current.due) {
        throw new Error("Day changed");
      }
      if (!current.checked) item.completedDays.push(current.index);
    } else if (change.action === "step") {
      if (item.days !== 1) throw new Error("Plan changed");
      const states = ["todo", "doing", "done"];
      const delta = change.direction === "back" ? -1 : 1;
      item.status = states[states.indexOf(item.status) + delta] || item.status;
    } else if (change.action === "plan") {
      if (change.base !== signature(owner, item)) throw new Error("Plan changed");
      if (!validDays(change.days) || !Object.hasOwn(labels, change.status) ||
          !Array.isArray(change.completedDays) || !String(change.title || "").trim()) throw new Error("Invalid plan");
      item.title = change.title.trim();
      item.days = change.days;
      item.completedDays = change.completedDays;
      item.status = change.status;
      if (item.days > 1) item.startDate = startFor(owner, item);
      else delete item.startDate;
    } else throw new Error("Unknown action");
    Object.assign(item, normalize(item, item.checks));
    item.done = item.status === "done";
    if (!item.done || item.days === 1) delete item.lastActiveDay;
    else if (!previouslyDone || oldDays !== item.days) {
      // Finishing ahead of time must not bring the item back tomorrow.
      item.lastActiveDay = Math.min(item.days - 1, info(owner, item).index);
    }
    if (item.status === "doing") item.progress = "partial";
    else delete item.progress;
  }

  // Additional days link to the single original record. Do not insert duplicate ToDos.
  function appears(owner, item, date, now) {
    if (item.days <= 1 || owner.status === "done") return false;
    const day = info(owner, item, date);
    if (item.status === "done") return day.due && date <= now && day.index <= (item.lastActiveDay ?? item.days - 1);
    return day.due || (date === now && day.missed > 0);
  }

  function summary(owner, items, date = today()) {
    const count = items.filter(item => item.status === "done").length;
    const parts = ["サブ " + count + "/" + items.length + "件完了"];
    const multi = items.filter(item => item.days > 1 && item.status !== "done");
    const now = today();
    const plans = multi.map(item => info(owner, item, date));
    const due = plans.filter(p => p.due && !p.checked).length;
    if (due) parts.push((date === now ? "本日分 " : "この日 ") + due + "件");
    else if (plans.some(p => p.checked)) parts.push(date === now ? "本日分完了" : "この日分完了");
    if (date === now && plans.some(p => p.missed)) parts.push("前日以前に未完了あり");
    return parts.join("・");
  }

  window.TMTDays = {
    labels, maxDays, today, dateAt, shortDate, validDays, indices, normalize, startFor,
    info, signature, apply, appears, summary
  };
})();

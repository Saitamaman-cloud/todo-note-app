(function () {
  "use strict";

  // A browser Back action must not leave a modal covering another page.
  window.addEventListener("hashchange", () => {
    document.querySelectorAll(".subtask-dialog[open]").forEach(dialog => dialog.close());
  });

  const STATUS_HOLD_MS = 600;

  function bindStatusGesture(row, button, step) {
    let press = null;
    function cancel() {
      if (!press) return;
      clearTimeout(press.timer);
      press = null;
      window.removeEventListener("blur", cancel);
      window.removeEventListener("scroll", cancel, true);
      document.removeEventListener("visibilitychange", cancel);
    }
    function finish(action) {
      cancel();
      if (!document.hidden && row.isConnected && row.closest(".view.is-active")) {
        step(action);
      }
    }
    function matches(e) {
      return press && press.id === e.pointerId;
    }
    function moved(e) {
      return Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10;
    }
    button.style.userSelect = "none";
    button.style.webkitTouchCallout = "none";
    button.addEventListener("contextmenu", e => e.preventDefault());
    button.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0 || press) return;
      button.setPointerCapture(e.pointerId);
      press = {
        id: e.pointerId, x: e.clientX, y: e.clientY, start: e.timeStamp,
        timer: setTimeout(() => finish("back"), STATUS_HOLD_MS)
      };
      window.addEventListener("blur", cancel);
      window.addEventListener("scroll", cancel, true);
      document.addEventListener("visibilitychange", cancel);
    });
    button.addEventListener("pointermove", e => {
      if (matches(e) && moved(e)) cancel();
    });
    for (const type of ["pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, e => { if (matches(e)) cancel(); });
    }
    button.addEventListener("pointerup", e => {
      if (!matches(e)) return;
      if (moved(e)) return cancel();
      finish(e.timeStamp - press.start >= STATUS_HOLD_MS ? "back" : "next");
    });
  }

  function durationPicker(onChange) {
    const box = document.createElement("fieldset");
    box.className = "subtask-duration";
    const legend = document.createElement("legend");
    legend.textContent = "実施日数";
    const choices = document.createElement("div");
    const custom = document.createElement("input");
    custom.type = "number";
    custom.min = 1;
    custom.max = TMTDays.maxDays;
    custom.inputMode = "numeric";
    custom.className = "input";
    custom.placeholder = "1〜365日";
    custom.setAttribute("aria-label", "実施日数を指定");
    let choice = 1;
    const read = () => choice || Number(custom.value);
    const buttons = [1, 2, 3, 0].map(n => {
      const b = button(n ? n + "日" : "指定", "duration-choice");
      b.addEventListener("click", () => {
        choose(n);
        if (!n) custom.focus();
        onChange(read());
      });
      choices.append(b);
      return b;
    });
    function choose(n) {
      choice = n;
      buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(n === [1, 2, 3, 0][i])));
      custom.hidden = Boolean(n);
      custom.disabled = Boolean(n);
      custom.required = !n;
    }
    function set(n) {
      custom.value = n > 3 ? n : "";
      choose(n > 3 ? 0 : n);
    }
    custom.addEventListener("input", () => onChange(read()));
    box.append(legend, choices, custom);
    set(1);
    return { box, set, read };
  }

  function planEditor() {
    const box = document.createElement("div");
    box.className = "subtask-plan";
    const picker = durationPicker(draw);
    const legacy = document.createElement("p");
    legacy.className = "muted old-record";
    const options = document.createElement("div");
    const status = document.createElement("select");
    status.className = "input";
    status.setAttribute("aria-label", "サブToDoの状態");
    for (const [value, label] of Object.entries(TMTDays.labels)) status.add(new Option(label, value));
    const dates = document.createElement("div");
    dates.className = "day-records";
    const all = button("すべて完了", "secondary-button mark-all-days");
    const reset = button("未着手に戻す", "text-button reset-days");
    const actions = document.createElement("div");
    actions.className = "day-actions";
    actions.append(all, reset);
    const progress = document.createElement("p");
    progress.className = "day-tally";
    options.append(progress, dates, actions);
    box.append(picker.box, legacy, status, options);
    let base, item, start, marked, started;

    function open(owner, record) {
      item = record;
      base = TMTDays.signature(owner, item);
      start = TMTDays.startFor(owner, item);
      marked = new Set(item.completedDays);
      started = item.status === "doing" && !marked.size;
      status.value = item.status === "done" && item.days > 1 ? "doing" : item.status;
      legacy.hidden = !item.legacyChecks;
      legacy.textContent = item.legacyChecks ? "以前のチェック済み番号  " +
        item.legacyChecks.flatMap((v, i) => v ? [i + 1] : []).join("・") : "";
      picker.set(item.days);
      draw();
      dates.scrollTop = 0;
    }

    function draw() {
      const n = picker.read();
      status.hidden = n !== 1;
      options.hidden = !TMTDays.validDays(n) || n === 1;
      if (options.hidden) return;
      dates.replaceChildren();
      const now = TMTDays.today();
      const tally = () => {
        const count = TMTDays.indices(n).filter(i => marked.has(i)).length;
        progress.textContent = "日別の記録　" + count + " / " + n + "日完了";
      };
      for (let i = 0; i < n; i++) {
        const date = TMTDays.dateAt(start, i);
        const line = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = marked.has(i);
        check.addEventListener("change", () => {
          if (check.checked) marked.add(i);
          else marked.delete(i);
          tally();
        });
        line.append(check, TMTDays.shortDate(date) + (date === now ? "（今日）" : ""));
        dates.append(line);
      }
      tally();
    }
    all.addEventListener("click", () => {
      TMTDays.indices(picker.read()).forEach(i => marked.add(i));
      draw();
    });
    reset.addEventListener("click", () => {
      started = false;
      marked.clear();
      draw();
    });
    function change(title) {
      const days = picker.read();
      if (!TMTDays.validDays(days)) return null;
      if (days < item.days && item.completedDays.some(i => days === 1 || i >= days) &&
          !confirm("日数を短くすると、期間から外れる日別の完了記録が消えます。変更しますか？")) return null;
      return {
        action: "plan", id: item.id, base, title, days,
        status: days === 1 ? status.value : started ? "doing" : "todo",
        completedDays: days > 1 ? Array.from(marked).filter(i => i < days) : []
      };
    }
    return { box, open, change };
  }

  function editor(container, { kind, owner, onSaved, saveChange }) {
    let current = owner;
    let busy = false;
    let selectedId = null;
    const draft = kind === "draft";
    const daily = kind === "todo";
    const plan = daily ? planEditor() : null;
    container.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
    container.replaceChildren();
    const summary = document.createElement("p");
    summary.className = "muted subtask-summary";
    const hint = document.createElement("p");
    hint.className = "muted subtask-hint";
    hint.textContent = !daily ? "項目名を押すと編集・削除できます"
      : "左の□で「今日やる」を選択。選択中はその項目だけ完了できます。1日はタップで完了、長押しで戻します。";
    const list = document.createElement("div");
    list.className = "subtask-list";
    list.setAttribute("role", "list");
    const toggle = button("＋ サブToDoを追加", "text-button subtask-add-toggle");
    toggle.setAttribute("aria-expanded", "false");
    const form = document.createElement("form");
    form.className = "subtask-add-form";
    form.id = `${container.id}-add-form`;
    form.hidden = true;
    toggle.setAttribute("aria-controls", form.id);
    const input = document.createElement("input");
    input.className = "input";
    input.placeholder = "サブToDoの内容";
    input.setAttribute("aria-label", "追加するサブToDoの内容");
    input.required = true;
    const add = button(draft ? "リストに追加" : "追加", "primary-button compact");
    add.type = "submit";
    form.append(input, add);
    const range = document.createElement("p");
    range.className = "muted day-range";
    function showRange(days) {
      range.hidden = !(TMTDays.validDays(days) && days > 1);
      if (range.hidden) return;
      if (draft) {
        range.textContent = container.id === "todo-form-subtasks" ? "親ToDoの日から毎日" : "追加した日から毎日";
        return;
      }
      const start = current.date || TMTDays.today();
      range.textContent = TMTDays.shortDate(start) + " 〜 " + TMTDays.shortDate(TMTDays.dateAt(start, days - 1)) +
        (current.date ? "　親ToDoの日から毎日" : "　今日から毎日");
    }
    const duration = daily || draft ? durationPicker(showRange) : null;
    if (duration) {
      form.append(duration.box, range);
      showRange(1);
    }
    if (draft) {
      const note = document.createElement("small");
      note.className = "muted draft-note";
      note.textContent = "「追加」で入力中の分もToDoと一緒に保存します。";
      form.append(note);
    }
    toggle.addEventListener("click", async () => {
      if (draft && !form.hidden && input.value.trim()) {
        if (!form.reportValidity() || !await mutate({ action: "add", title: input.value.trim(), days: duration.read() })) return;
        input.value = "";
        duration.set(1);
        showRange(1);
      }
      form.hidden = !form.hidden;
      if (draft) container.classList.toggle("is-open", !form.hidden);
      toggle.setAttribute("aria-expanded", String(!form.hidden));
      toggle.textContent = form.hidden ? "＋ サブToDoを追加" : "入力欄を閉じる";
      if (!form.hidden) input.focus({ preventScroll: !draft });
    });
    const message = document.createElement("p");
    message.className = "muted subtask-message";
    message.setAttribute("role", "status");

    const dialog = document.createElement("dialog");
    dialog.className = "subtask-dialog";
    const heading = document.createElement("h2");
    heading.id = `${container.id}-edit-heading`;
    heading.textContent = "サブToDoを編集";
    dialog.setAttribute("aria-labelledby", heading.id);
    const editForm = document.createElement("form");
    editForm.className = "subtask-edit-form";
    const label = document.createElement("label");
    label.textContent = "内容";
    label.htmlFor = `${container.id}-edit-input`;
    const field = document.createElement("textarea");
    field.id = label.htmlFor;
    field.className = "textarea";
    field.rows = 3;
    field.required = true;
    field.setAttribute("aria-label", "サブToDoの内容を編集");
    const editMessage = document.createElement("p");
    editMessage.className = "muted subtask-message";
    editMessage.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "subtask-dialog-actions";
    const save = button("保存", "primary-button");
    save.type = "submit";
    const cancel = button("キャンセル", "secondary-button");
    cancel.autofocus = true;
    cancel.addEventListener("click", () => { if (!busy) dialog.close(); });
    const remove = button("削除", "danger-button subtask-delete");
    actions.append(save, cancel);
    const draftDuration = draft ? durationPicker(() => {}) : null;
    editForm.append(heading, label, field);
    if (draft) editForm.append(draftDuration.box);
    if (plan) editForm.append(plan.box);
    editForm.append(editMessage, actions, remove);
    dialog.append(editForm);
    dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      // The saved row has been re-rendered; return focus to its new button.
      if (!container.closest(".view")?.classList.contains("is-active")) return;
      const row = Array.from(list.children).find(row => row.dataset.subtaskId === selectedId);
      (row?.querySelector(".subtask-title") || toggle).focus({ preventScroll: true });
    });
    const sort = orderDialog(container,
      () => window.TMTDB.normalizeSubtasks(current.subtasks), mutate);
    const toolbar = document.createElement("div");
    toolbar.className = "subtask-toolbar";
    if (!draft) toolbar.append(summary);
    const planAll = daily ? button("", "secondary-button subtask-plan-all") : null;
    if (planAll) toolbar.append(planAll);
    toolbar.append(sort.open);
    container.append(toolbar);
    if (draft) container.append(summary);
    container.append(hint, list, toggle, form, message, dialog);
    container.append(sort.dialog);

    async function mutate(change) {
      if (busy) return false;
      busy = true;
      dialog.setAttribute("aria-busy", "true");
      const controls = Array.from(container.querySelectorAll("button:enabled,input:enabled,textarea:enabled,select:enabled"));
      controls.forEach(el => el.disabled = true);
      try {
        current = saveChange
          ? await saveChange(change, current)
          : await window.TMTDB.changeSubtask(kind, current.id, change);
        onSaved?.(current);
        render();
        message.textContent = kind === "routine" && change.action === "reorder"
          ? "並び順を下書きに保存しました。「登録する」で各日の予定に反映します。"
          : draft ? "" : "保存しました";
        editMessage.textContent = "";
        return true;
      } catch (error) {
        const text = error?.message === "Not selected" ? "この項目も左の「今日やる」にチェックしてから完了してください。"
          : error?.message === "Plan changed" ? "別の変更があります。いったんToDoを開き直してください。"
          : error?.message === "Day changed" ? "日付が変わりました。本日分をもう一度確認してください。"
          : "保存できませんでした。内容を残しています。もう一度お試しください。";
        if (error?.message === "Day changed") render();
        if (change.action === "reorder") {
          sort.status.textContent = error?.message === "Subtask order conflict"
            ? "項目が変更されました。キャンセルして、画面を開き直してください。"
            : "保存できませんでした。並び順を残しています。もう一度「完了」を押してください。";
          return false;
        }
        message.textContent = text;
        editMessage.textContent = text;
        return false;
      } finally {
        busy = false;
        dialog.removeAttribute("aria-busy");
        controls.forEach(el => el.disabled = false);
      }
    }
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const title = input.value.trim();
      const days = duration?.read() ?? 1;
      if (title && TMTDays.validDays(days) && await mutate({ action: "add", title, days })) {
        input.value = "";
        duration?.set(1);
        showRange(1);
        input.focus({ preventScroll: true });
      }
    });
    editForm.addEventListener("submit", async event => {
      event.preventDefault();
      const title = field.value.trim();
      if (!title) { editMessage.textContent = "内容を入力してください。"; field.focus(); return; }
      const change = plan ? plan.change(title) : { action: "title", id: selectedId, title, days: draftDuration?.read() };
      if (change && await mutate(change)) dialog.close();
    });
    remove.addEventListener("click", async () => {
      const item = window.TMTDB.normalizeSubtasks(current.subtasks).find(item => item.id === selectedId);
      if (item && !busy && confirm(`サブToDo「${item.title}」を削除しますか？`)) {
        if (await mutate({ action: "delete", id: item.id })) dialog.close();
      }
    });

    function render() {
      const items = window.TMTDB.normalizeSubtasks(current.subtasks);
      sort.open.hidden = items.length < 2;
      summary.textContent = daily ? TMTDays.summary(current, items)
        : items.length + "件（各日のToDoへ未完了で追加）";
      const today = TMTDays.today();
      const selected = daily ? items.filter(item => item.plannedOn === today) : [];
      if (planAll) {
        const all = selected.length === items.length;
        planAll.hidden = !items.length;
        planAll.textContent = all ? "今日やる：全解除" : "今日やる：全選択";
        planAll.onclick = () => mutate({ action: "selectAllToday", date: today, selected: !all });
      }
      if (selected.length) {
        const completed = selected.filter(item => item.status === "done" ||
          (item.days > 1 && TMTDays.info(current, item, today).checked)).length;
        summary.textContent = "今日やる " + completed + "/" + selected.length + "件完了 ・ " + summary.textContent;
      }
      hint.hidden = !items.length;
      list.replaceChildren();
      if (draft) {
        container.classList.toggle("has-items", items.length > 0);
        summary.hidden = list.hidden = !items.length;
        summary.textContent = "サブToDo " + items.length + "件";
        if (!items.length) return;
      }
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "サブToDoはありません。必要なときに追加できます。";
        list.append(empty);
      }
      items.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "subtask-row " + (daily ? "daily-row" : "is-template");
        row.dataset.subtaskId = item.id;
        row.setAttribute("role", "listitem");
        const title = button(item.title + (draft && item.days > 1 ? "（" + item.days + "日間）" : ""), "subtask-title");
        const name = document.createElement("span");
        name.className = "subtask-name";
        name.textContent = title.textContent;
        title.replaceChildren(name);
        title.setAttribute("aria-label", item.title + "を編集");
        title.setAttribute("aria-haspopup", "dialog");
        const open = () => {
          if (busy) return;
          selectedId = item.id;
          field.value = item.title;
          editMessage.textContent = "";
          plan?.open(current, item);
          draftDuration?.set(item.days);
          dialog.showModal();
          dialog.scrollTop = 0;
          cancel.focus({ preventScroll: true });
        };
        title.addEventListener("click", open);
        row.append(title);
        list.append(row);
        if (!daily) return;

        const planned = item.plannedOn === today;
        const restricted = selected.length > 0 && !planned;
        const target = document.createElement("label");
        target.className = "subtask-today-target";
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = planned;
        check.setAttribute("aria-label", item.title + "：今日やる");
        check.addEventListener("change", async () => {
          if (!await mutate({ action: "selectToday", id: item.id, date: today, selected: check.checked })) {
            check.checked = planned;
            return;
          }
          const saved = Array.from(list.children).find(el => el.dataset.subtaskId === item.id);
          saved?.querySelector(".subtask-today-target input")?.focus({ preventScroll: true });
        });
        target.append(check);
        row.prepend(target);
        row.classList.toggle("is-planned", planned);
        row.classList.toggle("is-done", item.status === "done");
        const label = TMTDays.labels[item.status];
        const badge = button(label, "status-badge subtask-status status-" + item.status);
        badge.dataset.status = item.status;
        if (restricted && item.status !== "done") {
          badge.disabled = true;
          badge.title = "左の「今日やる」を選択してください";
        }
        row.append(badge);
        async function saveStep(change) {
          if (await mutate({ id: item.id, ...change })) {
            const saved = Array.from(list.children).find(el => el.dataset.subtaskId === item.id);
            saved?.querySelector(".subtask-status").focus({ preventScroll: true });
          }
        }
        if (item.days === 1) {
          const step = direction => {
            if (direction === "next" && item.status === "done" || direction === "back" && item.status === "todo") return;
            saveStep({ action: "step", direction });
          };
          badge.setAttribute("aria-label", item.title + "：" + label + "。タップで完了、長押しで未着手に戻す");
          if (badge.disabled) return;
          bindStatusGesture(row, badge, step);
          badge.addEventListener("click", event => {
            if (!event.detail) step(event.shiftKey ? "back" : "next");
          });
          return;
        }

        badge.setAttribute("aria-label", item.title + "：" + label + "。日別の記録を編集");
        badge.setAttribute("aria-haspopup", "dialog");
        badge.addEventListener("click", open);
        const date = TMTDays.today();
        const day = TMTDays.info(current, item, date);
        // The title, progress and missed-day hint all open the same day editor.
        const detail = document.createElement("span");
        detail.className = "daily-info";
        detail.id = container.id + "-progress-" + index;
        const text = document.createElement("span");
        const total = item.completedDays.length + " / " + item.days + "日";
        if (item.status === "done") text.append("✓ 全日完了　", document.createElement("wbr"), total);
        else if (day.index < 0) text.textContent = TMTDays.shortDate(day.start) + "から " + item.days + "日間";
        else if (day.checked) text.append("✓ 本日分完了", document.createElement("wbr"), "・残り" + day.remaining + "日");
        else text.textContent = total + "完了";
        detail.append(text);
        if (day.missed) {
          const missed = document.createElement("span");
          missed.className = "day-missed";
          missed.textContent = "前日以前の未完了 " + day.missed + "日分 ›";
          detail.append(missed);
        }
        title.replaceChildren(name, detail);
        title.setAttribute("aria-describedby", detail.id);
        if (day.due && !day.checked) {
          const finish = button("本日分を完了", "finish-today");
          finish.setAttribute("aria-label", item.title + "の本日分を完了");
          finish.disabled = restricted;
          finish.addEventListener("click", () => saveStep({ action: "today", date, start: day.start }));
          row.insertBefore(finish, badge);
        }
      });
    }
    render();
    if (draft) return () => {
      const items = current.subtasks.slice();
      const pending = input.value.trim();
      if (pending && !form.reportValidity()) return null;
      if (pending) items.push({ title: pending, days: duration.read() });
      return window.TMTDB.freshSubtasks(items);
    };
    return updated => {
      if (updated?.id === current.id) current = updated;
      showRange(duration?.read());
      render();
    };
  }
  // The draft stays in this form until the parent is added successfully.
  function createDraft(container) {
    container.classList.remove("is-open", "has-items");
    return editor(container, {
      kind: "draft", owner: { subtasks: [] },
      saveChange(change, owner) {
        let items = owner.subtasks.slice();
        if (change.action === "add") items.push({ title: change.title, days: change.days });
        else if (change.action === "reorder") {
          const byId = new Map(items.map(item => [item.id, item]));
          if (change.order.length !== items.length || new Set(change.order).size !== items.length ||
              change.order.some(id => !byId.has(id))) throw new Error("Invalid order");
          items = change.order.map(id => byId.get(id));
        } else {
          const index = items.findIndex(item => item.id === change.id);
          if (index < 0) throw new Error("Missing subtask");
          if (change.action === "delete") items.splice(index, 1);
          else if (change.action === "title") items[index] = { ...items[index], title: change.title, days: change.days };
          else throw new Error("Invalid draft change");
        }
        return { subtasks: window.TMTDB.normalizeSubtasks(items) };
      }
    });
  }
  // The order lives only in this dialog until the user confirms it.
  function orderDialog(container, readItems, saveOrder) {
    const open = button("並べ替え", "secondary-button subtask-sort");
    open.setAttribute("aria-haspopup", "dialog");
    const dialog = document.createElement("dialog");
    dialog.className = "subtask-dialog order-dialog";
    const heading = document.createElement("h2");
    heading.textContent = "サブToDoの並べ替え";
    heading.id = container.id + "-order-heading";
    dialog.setAttribute("aria-labelledby", heading.id);
    const help = document.createElement("p");
    help.className = "muted";
    help.textContent = "左の ☰ を上下にドラッグするか、▲ ▼ で移動します。";
    const list = document.createElement("ol");
    list.className = "order-list";
    const status = document.createElement("p");
    status.className = "order-status";
    status.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "subtask-dialog-actions";
    const cancel = button("キャンセル", "secondary-button order-cancel");
    const done = button("完了", "primary-button order-done");
    cancel.autofocus = true;
    actions.append(cancel, done);
    dialog.append(heading, help, list, status, actions);
    let original = [];
    let drag = null;
    let saving = false;

    function updateArrows() {
      for (const row of list.children) {
        row.querySelector(".order-up").disabled = !row.previousElementSibling;
        row.querySelector(".order-down").disabled = !row.nextElementSibling;
      }
    }

    function refresh(moved) {
      updateArrows();
      status.classList.remove("is-error");
      const index = Array.from(list.children).indexOf(moved);
      status.textContent = index < 0 ? "「完了」で並び順を保存します。" :
        (index + 1) + "番目に移動しました（全" + original.length + "件）";
    }

    function step(row, up) {
      if (saving || drag) return;
      const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
      if (!neighbor) return;
      list.insertBefore(row, up ? neighbor : neighbor.nextElementSibling);
      refresh(row);
      const target = row.querySelector(up ? ".order-up" : ".order-down");
      (target.disabled ? row.querySelector("button:enabled") : target).focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
    }

    function addRow(item) {
      const row = document.createElement("li");
      row.dataset.subtaskId = item.id;
      const grip = document.createElement("span");
      grip.className = "order-grip";
      grip.textContent = "☰";
      grip.setAttribute("aria-hidden", "true");
      const title = document.createElement("span");
      title.className = "order-title";
      title.textContent = item.title;
      const up = button("▲", "secondary-button order-up");
      const down = button("▼", "secondary-button order-down");
      up.setAttribute("aria-label", item.title + "を上へ");
      down.setAttribute("aria-label", item.title + "を下へ");
      up.addEventListener("click", () => step(row, true));
      down.addEventListener("click", () => step(row, false));
      row.append(grip, title, up, down);
      list.append(row);
    }

    open.addEventListener("click", () => {
      if (saving || dialog.open) return;
      const items = readItems();
      if (items.length < 2) return;
      original = items.map(item => item.id);
      list.replaceChildren();
      items.forEach(addRow);
      refresh();
      dialog.showModal();
      list.scrollTop = 0;
    });

    // Capture on the stationary list. Reparenting the moving row must not
    // interrupt a touch gesture. Only the grip disables normal touch scrolling.
    list.addEventListener("pointerdown", event => {
      if (saving || drag || !event.isPrimary || event.button !== 0 ||
          !event.target.closest(".order-grip")) return;
      event.preventDefault();
      const row = event.target.closest("li");
      list.setPointerCapture(event.pointerId);
      drag = { row, id: event.pointerId, next: row.nextElementSibling,
        offset: event.clientY - row.getBoundingClientRect().top, y: event.clientY, frame: 0 };
      row.classList.add("is-moving");
    });

    function positionRow() {
      const { row, y, offset } = drag;
      row.style.transform = "";
      const rect = row.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      const top = Math.min(bounds.bottom - offset, Math.max(bounds.top - offset, y - offset));
      // Cross the midpoint of the neighboring row, even for multiline titles.
      let before = row.previousElementSibling;
      let after = row.nextElementSibling;
      if (top < rect.top) {
        while (before && top < before.getBoundingClientRect().top + before.offsetHeight / 2) {
          list.insertBefore(row, before);
          before = row.previousElementSibling;
        }
      } else {
        while (after && top + rect.height > after.getBoundingClientRect().top + after.offsetHeight / 2) {
          list.insertBefore(row, after.nextElementSibling);
          after = row.nextElementSibling;
        }
      }
      row.style.transform = "translateY(" + (top - row.getBoundingClientRect().top) + "px)";
    }

    function track() {
      if (!drag) return;
      drag.frame = 0;
      const bounds = list.getBoundingClientRect();
      const edge = Math.min(48, bounds.height / 4);
      const speed = Math.max(-12, Math.min(12,
        (Math.min(0, drag.y - bounds.top - edge) + Math.max(0, drag.y - bounds.bottom + edge)) / 3));
      const previous = list.scrollTop;
      if (speed && (speed < 0 ? drag.row.previousElementSibling : drag.row.nextElementSibling)) {
        list.scrollTop += speed;
      }
      positionRow();
      if (previous !== list.scrollTop) drag.frame = requestAnimationFrame(track);
    }

    list.addEventListener("pointermove", event => {
      if (drag?.id !== event.pointerId) return;
      drag.y = event.clientY;
      if (!drag.frame) drag.frame = requestAnimationFrame(track);
    });

    function finishDrag(commit) {
      if (!drag) return;
      const { row, next, frame, id } = drag;
      cancelAnimationFrame(frame);
      if (commit) positionRow();
      else list.insertBefore(row, next);
      drag = null;
      if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
      row.classList.remove("is-moving");
      row.style.transform = "";
      refresh(commit ? row : null);
    }
    list.addEventListener("pointerup", event => {
      if (drag?.id !== event.pointerId) return;
      drag.y = event.clientY;
      finishDrag(true);
    });
    for (const type of ["pointercancel", "lostpointercapture"]) {
      list.addEventListener(type, event => {
        if (drag?.id === event.pointerId) finishDrag(false);
      });
    }
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      finishDrag(false);
      list.replaceChildren();
    });
    dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
    cancel.addEventListener("click", () => { if (!saving) dialog.close(); });
    done.addEventListener("click", async () => {
      if (saving || drag) return;
      const order = Array.from(list.children, row => row.dataset.subtaskId);
      if (order.every((id, i) => id === original[i])) { dialog.close(); return; }
      saving = true;
      status.classList.remove("is-error");
      status.textContent = "保存中…";
      try {
        if (await saveOrder({ action: "reorder", order, original })) dialog.close();
      } finally {
        saving = false;
        if (dialog.open) {
          updateArrows();
          status.classList.add("is-error");
        }
      }
    });
    return { open, dialog, status };
  }

  function button(text, className) {
    const el = document.createElement("button");
    el.type = "button"; el.textContent = text; el.className = className;
    return el;
  }
  window.TMTSubtasks = { editor, createDraft, bindStatusGesture };
})();

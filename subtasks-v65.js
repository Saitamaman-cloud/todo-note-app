(function () {
  "use strict";

  // A browser Back action must not leave a modal covering another page.
  window.addEventListener("hashchange", () => {
    document.querySelectorAll(".subtask-dialog[open]").forEach(dialog => dialog.close());
  });

  function editor(container, { kind, owner, onSaved, saveChange }) {
    const draft = kind === "draft";
    const checkable = kind === "todo";
    let current = owner;
    let busy = false;
    let selectedId = null;
    let mode = 1;
    try { const saved = Number(localStorage.getItem("tmt-subtask-button-count")); if ([1,2,3].includes(saved)) mode = saved; } catch {}
    const modeToggle = button("", "secondary-button subtask-mode-toggle");
    modeToggle.hidden = !checkable;
    modeToggle.addEventListener("click", () => {
      if (busy) return;
      mode = mode % 3 + 1;
      try { localStorage.setItem("tmt-subtask-button-count", String(mode)); } catch {}
      render();
    });
    container.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
    container.replaceChildren();
    const summary = document.createElement("p");
    summary.className = "muted subtask-summary";
    const hint = document.createElement("p");
    hint.className = "muted subtask-hint";
    hint.textContent = !checkable ? "項目名を押すと編集・削除できます"
      : "数字は独立してオン／オフできます。表示を減らしても記録は残ります。項目名で編集・削除できます。";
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
    if (draft) {
      const note = document.createElement("small");
      note.className = "muted draft-note";
      note.textContent = "「追加」で入力中の分もToDoと一緒に保存します。";
      form.append(note);
    }
    toggle.addEventListener("click", async () => {
      if (draft && !form.hidden && input.value.trim()) {
        if (!await mutate({ action: "add", title: input.value.trim() })) return;
        input.value = "";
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
    editForm.append(heading, label, field, editMessage, actions, remove);
    dialog.append(editForm);
    dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      // The saved row has been re-rendered; return focus to its new button.
      if (!container.closest(".view")?.classList.contains("is-active")) return;
      const row = Array.from(list.children).find(row => row.dataset.subtaskId === selectedId);
      (row?.querySelector(".subtask-title") || toggle).focus({ preventScroll: true });
    });
    const sort = checkable || draft ? orderDialog(container,
      () => window.TMTDB.normalizeSubtasks(current.subtasks), mutate) : null;
    if (sort) {
      const toolbar = document.createElement("div");
      toolbar.className = "subtask-toolbar";
      if (checkable) toolbar.append(modeToggle);
      toolbar.append(sort.open);
      container.append(toolbar, sort.dialog);
    } else container.append(modeToggle);
    container.append(summary, hint, list, toggle, form, message, dialog);

    async function mutate(change) {
      if (busy) return false;
      busy = true;
      dialog.setAttribute("aria-busy", "true");
      container.querySelectorAll("button,input,textarea").forEach(el => el.disabled = true);
      try {
        current = saveChange
          ? await saveChange(change, current)
          : await window.TMTDB.changeSubtask(kind, current.id, change);
        onSaved?.(current);
        render();
        message.textContent = draft ? "" : "保存しました";
        editMessage.textContent = "";
        return true;
      } catch (error) {
        const text = "保存できませんでした。内容を残しています。もう一度お試しください。";
        if (change.action === "reorder") {
          sort.status.textContent = error?.message === "Subtask order conflict"
            ? "項目が変更されました。キャンセルして、ToDoを開き直してください。"
            : "保存できませんでした。並び順を残しています。もう一度「完了」を押してください。";
          return false;
        }
        message.textContent = text;
        editMessage.textContent = text;
        return false;
      } finally {
        busy = false;
        dialog.removeAttribute("aria-busy");
        container.querySelectorAll("button,input,textarea").forEach(el => el.disabled = false);
      }
    }
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const title = input.value.trim();
      if (title && await mutate({ action: "add", title })) {
        input.value = "";
        input.focus({ preventScroll: true });
      }
    });
    editForm.addEventListener("submit", async event => {
      event.preventDefault();
      const title = field.value.trim();
      if (!title) { editMessage.textContent = "内容を入力してください。"; field.focus(); return; }
      if (await mutate({ action: "title", id: selectedId, title })) dialog.close();
    });
    remove.addEventListener("click", async () => {
      const item = window.TMTDB.normalizeSubtasks(current.subtasks).find(item => item.id === selectedId);
      if (item && !busy && confirm(`サブToDo「${item.title}」を削除しますか？`)) {
        if (await mutate({ action: "delete", id: item.id })) dialog.close();
      }
    });

    function render() {
      const items = window.TMTDB.normalizeSubtasks(current.subtasks);
      if (sort) sort.open.hidden = items.length < 2;
      modeToggle.textContent = `ボタン表示：${mode}個 → ${mode % 3 + 1}個`;
      modeToggle.setAttribute("aria-label", `ボタン表示は現在${mode}個。${mode % 3 + 1}個に切り替える`);
      summary.textContent = draft ? `サブToDo ${items.length}件` : kind === "routine" ? `${items.length}件（各日のToDoへ未完了で追加）`
        : `${items.length}件・チェック数：${[0,1,2].map(i => `${i+1}＝${items.filter(item => item.checks[i]).length}件`).join("、")}`;
      hint.hidden = !items.length;
      list.replaceChildren();
      if (draft) {
        container.classList.toggle("has-items", items.length > 0);
        summary.hidden = list.hidden = !items.length;
        if (!items.length) return;
      }
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "サブToDoはありません。必要なときに追加できます。";
        list.append(empty);
      }
      items.forEach(item => {
        const row = document.createElement("div");
        row.className = `subtask-row subtask-numbered ${!checkable ? "is-template" : ""}`;
        row.style.setProperty("--subtask-button-count", mode);
        row.dataset.subtaskId = item.id;
        row.setAttribute("role", "listitem");
        if (checkable) {
          for (let index = 0; index < mode; index++) {
            const control = button(String(index + 1), "subtask-state subtask-number");
            control.dataset.checkIndex = index;
            control.setAttribute("aria-pressed", String(item.checks[index]));
            control.setAttribute("aria-label", `${item.title}：チェック${index+1}を${item.checks[index] ? "外す" : "付ける"}`);
            control.addEventListener("click", async () => {
              const saved = await mutate({ action: "check", id: item.id, index, checked: !item.checks[index] });
              if (saved) {
                const updated = Array.from(list.children).find(row => row.dataset.subtaskId === item.id);
                updated?.querySelector(`[data-check-index="${index}"]`)?.focus({ preventScroll: true });
              }
            });
            row.append(control);
          }
        }
        const title = button(item.title, "subtask-title");
        const hiddenChecks = item.checks.map((on,i) => on && i >= mode ? i+1 : null).filter(Boolean);
        if (kind !== "routine" && hiddenChecks.length) {
          const indicator = document.createElement("small");
          indicator.className = "subtask-hidden-checks";
          indicator.textContent = `（${hiddenChecks.join("・")}にチェック済み）`;
          title.append(indicator);
        }
        title.setAttribute("aria-label", `${item.title}を編集${hiddenChecks.length && kind !== "routine" ? "。" + hiddenChecks.join("・") + "にチェック済み" : ""}`);
        title.setAttribute("aria-haspopup", "dialog");
        title.addEventListener("click", () => {
          selectedId = item.id;
          field.value = item.title;
          editMessage.textContent = "";
          dialog.showModal();
          // Keep the keyboard closed until the user taps the text field.
          cancel.focus({ preventScroll: true });
        });
        row.append(title);
        list.append(row);
      });
    }
    render();
    if (draft) return () => {
      const items = current.subtasks.slice();
      const pending = input.value.trim();
      if (pending) items.push({ title: pending });
      return window.TMTDB.freshSubtasks(items);
    };
  }

  // The draft stays in this form until the parent is added successfully.
  function createDraft(container) {
    container.classList.remove("is-open", "has-items");
    return editor(container, {
      kind: "draft", owner: { subtasks: [] },
      saveChange(change, owner) {
        let items = owner.subtasks.slice();
        if (change.action === "add") items.push({ title: change.title });
        else if (change.action === "reorder") {
          const byId = new Map(items.map(item => [item.id, item]));
          if (change.order.length !== items.length || new Set(change.order).size !== items.length ||
              change.order.some(id => !byId.has(id))) throw new Error("Invalid order");
          items = change.order.map(id => byId.get(id));
        } else {
          const index = items.findIndex(item => item.id === change.id);
          if (index < 0) throw new Error("Missing subtask");
          if (change.action === "delete") items.splice(index, 1);
          else if (change.action === "title") items[index] = { ...items[index], title: change.title };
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
  window.TMTSubtasks = { editor, createDraft };
})();

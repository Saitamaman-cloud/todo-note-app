(function () {
  "use strict";

  const DB_NAME = "today-memo-todo-db";
  const DB_VERSION = 3;
  const ROUTINE_INPUT_STORE = "routineInputs";
  const TODO_STORE = "todos";
  const NOTE_STORE = "notes";
  const ROUTINE_STORE = "routines";
  const ROUTINE_HISTORY_STORE = "routineHistories";

  let dbPromise;

  function openDB() {
    if (dbPromise) {
      return dbPromise;
    }

    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ROUTINE_INPUT_STORE)) db.createObjectStore(ROUTINE_INPUT_STORE, { keyPath: "id" });

        if (!db.objectStoreNames.contains(TODO_STORE)) {
          const todoStore = db.createObjectStore(TODO_STORE, { keyPath: "id" });
          todoStore.createIndex("date", "date", { unique: false });
          todoStore.createIndex("updatedAt", "updatedAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(NOTE_STORE)) {
          const noteStore = db.createObjectStore(NOTE_STORE, { keyPath: "id" });
          noteStore.createIndex("date", "date", { unique: false });
          noteStore.createIndex("updatedAt", "updatedAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(ROUTINE_STORE)) {
          const routineStore = db.createObjectStore(ROUTINE_STORE, { keyPath: "id" });
          routineStore.createIndex("nextDueDate", "nextDueDate", { unique: false });
          routineStore.createIndex("category", "category", { unique: false });
          routineStore.createIndex("isActive", "isActive", { unique: false });
          routineStore.createIndex("updatedAt", "updatedAt", { unique: false });
        }

        if (!db.objectStoreNames.contains(ROUTINE_HISTORY_STORE)) {
          const historyStore = db.createObjectStore(ROUTINE_HISTORY_STORE, { keyPath: "id" });
          historyStore.createIndex("routineId", "routineId", { unique: false });
          historyStore.createIndex("doneDate", "doneDate", { unique: false });
          historyStore.createIndex("createdAt", "createdAt", { unique: false });
        }
      };

      request.onblocked = () => window.dispatchEvent(new Event("tmt-db-blocked"));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    });

    return dbPromise;
  }

  function createId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `${prefix}-${window.crypto.randomUUID()}`;
    }

    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  async function useStore(storeName, mode, callback) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      let result;

      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);

      result = callback(store);
      // Validation may reject before IndexedDB fires oncomplete.
      if (result instanceof Promise) result.catch(reject);
    });
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function getTodosByDate(date) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(TODO_STORE, "readonly");
      const index = transaction.objectStore(TODO_STORE).index("date");
      const request = index.getAll(date);

      request.onsuccess = () => {
        const todos = request.result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(todos);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async function getTodosByDateRange(startDate, endDate) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(TODO_STORE, "readonly");
      const index = transaction.objectStore(TODO_STORE).index("date");
      const range = IDBKeyRange.bound(startDate, endDate);
      const request = index.getAll(range);

      request.onsuccess = () => {
        const todos = request.result.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
        resolve(todos);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async function getAllTodos() {
    return useStore(TODO_STORE, "readonly", (store) => requestToPromise(store.getAll()));
  }

  // Read-only projections. Copy, deletion, month cleanup and routines still query original dates.
  async function visibleTodos(date) {
    const now = TMTDays.today();
    return (await getAllTodos()).filter(todo => todo.date === date ||
      normalizeSubtasks(todo.subtasks).some(item => TMTDays.appears(todo, item, date, now)));
  }

  async function getUndatedTodos() {
    const todos = await getAllTodos();
    return todos
      .filter((todo) => !todo.date)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  function makeTodo(title, date, time, options) {
    const now = new Date().toISOString();
    return {
      id: createId("todo"),
      date,
      title,
      details: typeof options.details === "string" ? options.details : "",
      subtasks: normalizeSubtasks(options.subtasks).map(item => item.days > 1
        ? { ...item, startDate: date || TMTDays.today() }
        : item),
      routineSubtaskIds: normalizeRoutineSubtaskIds(options.routineSubtaskIds, options.subtasks),
      status: "todo",
      time,
      isPriority: options.isPriority === true,
      routineId: options.routineId || "",
      routineDate: options.routineDate || "",
      createdByRoutine: options.createdByRoutine === true,
      routineAutoGenerated: options.routineAutoGenerated === true,
      createdAt: now,
      updatedAt: now
    };
  }

  async function addTodo(title, date, time = "", options = {}) {
    const todo = makeTodo(title, date, time, options);
    return useStore(TODO_STORE, "readwrite", store => new Promise((resolve, reject) => {
      if (!todo.routineId || !todo.routineAutoGenerated) { store.add(todo); resolve(todo); return; }
      const request = store.getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const existing = request.result.find(item => item.routineId === todo.routineId && (item.routineDate || item.date) === todo.routineDate);
        if (existing) resolve(existing);
        else { store.add(todo); resolve(todo); }
      };
    }));
  }

  // Check and insert the whole selection in one transaction. Never keep an
  // IndexedDB transaction open while the user decides how to handle duplicates.
  async function copyTodos(sources, date, options, decision = null) {
    if (!date || !sources.length) throw new Error("Missing copy destination or sources");
    const key = todo => JSON.stringify([todo.title || "", todo.time || ""]);
    return useStore(TODO_STORE, "readwrite", store => {
      const result = { copied: 0, conflicts: [], changed: false };
      for (const source of sources) {
        const read = store.get(source.id);
        read.onsuccess = () => {
          const todo = read.result;
          if (!todo || todo.updatedAt !== source.updatedAt || todo.date !== source.date ||
              todo.title !== source.title || todo.time !== source.time || todo.status !== source.status ||
              todo.details !== source.details || JSON.stringify(todo.subtasks) !== JSON.stringify(source.subtasks)) {
            result.changed = true;
          }
        };
      }
      // Requests on this transaction run in order, after all source checks above.
      const readDate = store.index("date").getAll(date);
      readDate.onsuccess = () => {
        if (result.changed) return;
        const seen = new Set(readDate.result.map(key));
        const duplicates = new Set();
        for (const source of sources) {
          const k = key(source);
          if (seen.has(k)) duplicates.add(source.id);
          seen.add(k);
        }
        const ids = [...duplicates];
        if (decision && JSON.stringify(decision.ids) !== JSON.stringify(ids)) {
          result.changed = true;
          return;
        }
        if (ids.length && !decision) {
          result.conflicts = ids;
          return;
        }
        for (const source of sources) {
          if (duplicates.has(source.id) && !decision?.includeDuplicates) continue;
          const children = options.includeSubtasks
            ? freshSubtasks(source.subtasks, { preserveDone: options.preserveSubtaskDone }) : [];
          store.add(makeTodo(source.title, date, source.time || "", {
            details: source.details || "", subtasks: children
          }));
          result.copied++;
        }
      };
      return result;
    });
  }

  // Apply only the new status to the latest record. Never replay a list snapshot.
  async function changeTodoStatus(id, nextStatus) {
    return useStore(TODO_STORE, "readwrite", store => new Promise((resolve, reject) => {
      const request = store.get(id);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const todo = request.result;
        if (!todo) { reject(new Error("ToDo not found")); return; }
        try {
          const status = nextStatus(todo.status, todo);
          if (!["todo", "doing", "done"].includes(status)) throw new Error("Invalid status");
          const updated = { ...todo, status, updatedAt: new Date().toISOString() };
          store.put(updated);
          resolve(updated);
        } catch (error) { reject(error); }
      };
    }));
  }

  async function updateTodo(todo) {
    return useStore(TODO_STORE, "readwrite", (store) => new Promise((resolve, reject) => {
      const request = store.get(todo.id);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        if (!request.result) { reject(new Error("ToDo not found")); return; }
        // Parent edits must not overwrite a newer subtask edit from another view.
        const nextTodo = { ...request.result, ...todo, subtasks: normalizeSubtasks(request.result.subtasks), updatedAt: new Date().toISOString() };
        if (request.result.date && !nextTodo.date) {
          nextTodo.subtasks.forEach(item => { if (item.days > 1) item.startDate = request.result.date; });
        }
        if (nextTodo.routineId && nextTodo.date !== request.result.date) nextTodo.routineAutoGenerated = false;
        store.put(nextTodo);
        resolve(nextTodo);
      };
    }));
  }

  function subtaskChecks(item) {
    return Array.isArray(item.checks)
      ? [0, 1, 2].map(i => item.checks[i] === true)
      : [item.progress === "partial", item.done === true, false];
  }

  function normalizeSubtasks(items) {
    const seen = new Set();
    return (Array.isArray(items) ? items : []).filter(item => item && typeof item.title === "string" && item.title.trim()).map(item => {
      let id = typeof item.id === "string" && item.id ? item.id : createId("subtask");
      if (seen.has(id)) id = createId("subtask");
      seen.add(id);
      const checks = subtaskChecks(item);
      const plan = TMTDays.normalize(item, checks);
      return {
        id, title: item.title.trim(), checks, ...plan, done: plan.status === "done",
        ...(typeof item.plannedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.plannedOn)
          ? { plannedOn: item.plannedOn } : {}),
        ...(plan.status === "doing" ? { progress: "partial" } : {}),
        ...(typeof item.routineSubtaskId === "string" && item.routineSubtaskId
          ? { routineSubtaskId: item.routineSubtaskId } : {})
      };
    });
  }

  function freshSubtasks(items, options = {}) {
    const preserve = options.preserveDone === true && !options.fromRoutine;
    return normalizeSubtasks(items).map(item => {
      // A copy starts with its own selection, even when preserving progress.
      const { routineSubtaskId, plannedOn, ...data } = item;
      return {
        ...(preserve ? data : {
          title: item.title, days: item.days, status: "todo", completedDays: [],
          checks: [false, false, false], done: false
        }),
        id: createId("subtask"),
        ...(options.fromRoutine ? { routineSubtaskId: item.id } : {})
      };
    });
  }

  function normalizeRoutineSubtaskIds(ids, items) {
    return Array.from(new Set([
      ...(Array.isArray(ids) ? ids.filter(id => typeof id === "string" && id) : []),
      ...(Array.isArray(items) ? items.map(item => item?.routineSubtaskId).filter(id => typeof id === "string" && id) : [])
    ]));
  }

  // Remember applied template IDs even if a user removes a child on one date.
  // Legacy records have no IDs: use the previous template to identify removed items.
  function mergeRoutineSubtasks(todo, templates, previousTemplates) {
    let items = normalizeSubtasks(todo.subtasks);
    const currentTemplates = normalizeSubtasks(templates);
    const previousIds = new Set(normalizeSubtasks(previousTemplates).map(item => item.id));
    const activeIds = new Set(currentTemplates.map(item => item.id));
    const known = new Set(normalizeRoutineSubtaskIds(todo.routineSubtaskIds, items));
    let added = 0;
    let changed = false;
    normalizeSubtasks(previousTemplates).forEach(template => {
      if (activeIds.has(template.id) || known.has(template.id)) return;
      const match = items.find(item => !item.routineSubtaskId && item.title === template.title);
      if (match) {
        match.routineSubtaskId = template.id;
        known.add(template.id);
      }
    });
    const removed = items.filter(item => item.routineSubtaskId && !activeIds.has(item.routineSubtaskId)).length;
    if (removed) {
      items = items.filter(item => !item.routineSubtaskId || activeIds.has(item.routineSubtaskId));
      changed = true;
    }
    for (const id of known) {
      if (!activeIds.has(id)) {
        known.delete(id);
        changed = true;
      }
    }
    currentTemplates.forEach(template => {
      if (known.has(template.id)) return;
      // Only adopt a legacy child for a template that existed before this save.
      // A newly added template must never take ownership of a same-name personal child.
      const match = previousIds.has(template.id)
        ? items.find(item => !item.routineSubtaskId && item.title === template.title) : null;
      if (match) match.routineSubtaskId = template.id;
      else {
        items.push(...freshSubtasks([template], { fromRoutine: true }));
        added += 1;
      }
      known.add(template.id);
      changed = true;
    });
    // A normal save (including append/delete) must not undo a day's custom order.
    // Only move template children within their existing slots, keeping local extras in place.
    const defaultOrder = [...previousIds].filter(id => activeIds.has(id))
      .concat([...activeIds].filter(id => !previousIds.has(id)));
    if (currentTemplates.some((t, i) => t.id !== defaultOrder[i])) {
      const rank = new Map(currentTemplates.map((t, i) => [t.id, i]));
      const ordered = items.filter(item => rank.has(item.routineSubtaskId))
        .sort((a, b) => rank.get(a.routineSubtaskId) - rank.get(b.routineSubtaskId));
      let next = 0;
      items = items.map(item => {
        if (!rank.has(item.routineSubtaskId)) return item;
        const replacement = ordered[next++];
        if (replacement !== item) changed = true;
        return replacement;
      });
    }
    return { todo: changed ? { ...todo, subtasks: items, routineSubtaskIds: Array.from(known) } : todo, added, removed, changed };
  }

  // Validate the original IDs and move the latest records, not the dialog's snapshots.
  function reorderSubtasks(rows, { original, order }) {
    if (!Array.isArray(rows) || !Array.isArray(original) || !Array.isArray(order) ||
        original.length !== rows.length || order.length !== rows.length ||
        new Set(order).size !== rows.length ||
        !original.every((id, i) => typeof id === "string" && id && id === rows[i]?.id)) {
      throw new Error("Subtask order conflict");
    }
    const byId = new Map(rows.map(row => [row.id, row]));
    if (!order.every(id => byId.has(id))) throw new Error("Subtask order conflict");
    return order.map(id => byId.get(id));
  }

  async function changeSubtask(kind, ownerId, change) {
    const storeName = kind === "routine" ? ROUTINE_STORE : TODO_STORE;
    return useStore(storeName, "readwrite", store => new Promise((resolve, reject) => {
      const request = store.get(ownerId);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const owner = request.result;
        if (!owner) { reject(new Error("Parent not found")); return; }
        if (kind === "routine" && !owner.isDraft) { reject(new Error("Edit routine through draft")); return; }
        let items = normalizeSubtasks(owner.subtasks);
        if (kind === "todo" && change.action === "selectAllToday") {
          const today = TMTDays.today();
          if (change.date !== today) { reject(new Error("Day changed")); return; }
          // Change just today's selection in one transaction, keeping progress and order intact.
          for (const item of items) {
            if (change.selected) item.plannedOn = today;
            else if (item.plannedOn === today) delete item.plannedOn;
          }
        } else if (change.action === "reorder" && (kind === "todo" || kind === "routine")) {
          try { items = reorderSubtasks(owner.subtasks, change); }
          catch (error) { reject(error); return; }
        } else if (change.action === "add") {
          const title = String(change.title || "").trim();
          if (!title) { reject(new Error("Title required")); return; }
          const days = change.days ?? 1;
          if (!TMTDays.validDays(days)) { reject(new Error("Invalid days")); return; }
          items.push(...normalizeSubtasks([{
            title, days, startDate: owner.date || TMTDays.today(), status: "todo"
          }]));
        } else {
          const item = items.find(item => item.id === change.id);
          if (!item) { reject(new Error("Subtask not found")); return; }
          if (change.action === "delete") items = items.filter(item => item.id !== change.id);
          else if (change.action === "title" && String(change.title || "").trim()) item.title = String(change.title).trim();
          else if (kind === "todo") {
            try {
              const today = TMTDays.today();
              if (change.action === "selectToday") {
                if (change.date !== today) throw new Error("Day changed");
                if (change.selected) item.plannedOn = today;
                else delete item.plannedOn;
              } else {
                const restricted = item.plannedOn !== today && items.some(other => other.plannedOn === today);
                const wasDone = item.status === "done";
                const completed = item.completedDays.slice();
                TMTDays.apply(owner, item, change);
                // Recheck against the latest stored selection, including edits from another tab.
                if (restricted && ((!wasDone && item.status === "done") ||
                    item.completedDays.some(day => !completed.includes(day)))) {
                  throw new Error("Not selected");
                }
              }
            }
            catch (error) { reject(error); return; }
          } else { reject(new Error("Invalid subtask edit")); return; }
        }
        const updated = { ...owner, subtasks: items, updatedAt: new Date().toISOString() };
        store.put(updated);
        resolve(updated);
      };
    }));
  }

  async function getTodo(id) {
    return useStore(TODO_STORE, "readonly", (store) => requestToPromise(store.get(id)));
  }

  async function saveRoutineInputs(id, values) {
    await useStore(ROUTINE_INPUT_STORE, "readwrite", store => store.put({ id: id || "new", values }));
  }
  async function getRoutineInputs(id) {
    return useStore(ROUTINE_INPUT_STORE, "readonly", store => requestToPromise(store.get(id || "new")));
  }
  async function deleteRoutineInputs(id) {
    await useStore(ROUTINE_INPUT_STORE, "readwrite", store => store.delete(id || "new"));
  }

  // A stale or reopened item cancels the whole deletion. Remember generated
  // dates in the same transaction so the next routine sync cannot recreate them.
  async function deleteCompletedTodos(targets) {
    if (!targets.length) return;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([TODO_STORE, ROUTINE_STORE], "readwrite");
      const todos = tx.objectStore(TODO_STORE);
      const routines = tx.objectStore(ROUTINE_STORE);
      const exclusions = new Map();
      let remaining = targets.length;
      let conflict = false;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(conflict ? new Error("completed-conflict") : tx.error || new Error("delete-failed"));
      for (const expected of targets) {
        const lookup = todos.get(expected.id);
        lookup.onsuccess = () => {
          const item = lookup.result;
          if (!item || item.status !== "done" || item.updatedAt !== expected.updatedAt ||
              item.title !== expected.title || item.date !== expected.date || item.time !== expected.time ||
              item.details !== expected.details || JSON.stringify(item.subtasks) !== JSON.stringify(expected.subtasks)) {
            conflict = true;
            tx.abort();
            return;
          }
          todos.delete(item.id);
          const date = item.routineDate || item.date;
          if (item.routineId && date) {
            if (!exclusions.has(item.routineId)) exclusions.set(item.routineId, new Set());
            exclusions.get(item.routineId).add(date);
          }
          if (--remaining) return;
          for (const [id, dates] of exclusions) {
            const lookupRoutine = routines.get(id);
            lookupRoutine.onsuccess = () => {
              const routine = lookupRoutine.result;
              if (!routine) return;
              const prior = Array.isArray(routine.excludedTodoDates) ? routine.excludedTodoDates : [];
              routines.put({ ...routine, excludedTodoDates: [...new Set([...prior, ...dates])].sort(),
                updatedAt: new Date().toISOString() });
            };
          }
        };
      }
    });
  }

  async function deleteTodo(id) {
    await useStore(TODO_STORE, "readwrite", (store) => store.delete(id));
  }

  async function getNote(id) {
    return useStore(NOTE_STORE, "readonly", (store) => requestToPromise(store.get(id)));
  }

  async function getAllNotes() {
    const notes = await useStore(NOTE_STORE, "readonly", (store) => requestToPromise(store.getAll()));
    return notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async function saveNote(note) {
    const now = new Date().toISOString();
    const savedNote = {
      id: note.id || createId("note"),
      title: note.title,
      body: note.body,
      date: note.date || now.slice(0, 10),
      createdAt: note.createdAt || now,
      updatedAt: now
    };

    await useStore(NOTE_STORE, "readwrite", (store) => store.put(savedNote));
    return savedNote;
  }

  async function deleteNote(id) {
    await useStore(NOTE_STORE, "readwrite", (store) => store.delete(id));
  }

  function normalizeRoutine(routine) {
    const now = new Date().toISOString();
    return {
      id: routine.id || createId("routine"),
      title: String(routine.title || "").trim(),
      category: String(routine.category || "その他").trim() || "その他",
      description: String(routine.description || ""),
      subtasks: normalizeSubtasks(routine.subtasks),
      isDraft: routine.isDraft === true,
      draftOf: typeof routine.draftOf === "string" ? routine.draftOf : "",
      repeatType: ["daily", "everyNDays", "weekly", "monthly", "manual"].includes(routine.repeatType) ? routine.repeatType : "daily",
      intervalDays: Number.isFinite(Number(routine.intervalDays)) ? Math.max(1, Number(routine.intervalDays)) : 1,
      daysOfWeek: Array.isArray(routine.daysOfWeek) ? routine.daysOfWeek.map(String) : [],
      dayOfMonth: Number.isFinite(Number(routine.dayOfMonth)) ? Math.min(31, Math.max(1, Number(routine.dayOfMonth))) : 1,
      startDate: typeof routine.startDate === "string" ? routine.startDate : "",
      endDate: typeof routine.endDate === "string" ? routine.endDate : "",
      lastDoneDate: typeof routine.lastDoneDate === "string" ? routine.lastDoneDate : "",
      nextDueDate: typeof routine.nextDueDate === "string" ? routine.nextDueDate : "",
      defaultTime: typeof routine.defaultTime === "string" ? routine.defaultTime : "",
      isActive: routine.isActive !== false,
      autoCreateTodo: routine.autoCreateTodo === true,
      excludedTodoDates: Array.isArray(routine.excludedTodoDates) ? routine.excludedTodoDates.map(String) : [],
      createdAt: routine.createdAt || now,
      updatedAt: now
    };
  }

  async function getAllRoutines(includeDrafts = false) {
    const routines = await useStore(ROUTINE_STORE, "readonly", (store) => requestToPromise(store.getAll()));
    return routines.filter(routine => includeDrafts || !routine.isDraft).sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (!a.nextDueDate && b.nextDueDate) return 1;
      if (a.nextDueDate && !b.nextDueDate) return -1;
      return String(a.nextDueDate || "").localeCompare(String(b.nextDueDate || "")) || a.title.localeCompare(b.title);
    });
  }

  async function getRoutine(id) {
    return useStore(ROUTINE_STORE, "readonly", (store) => requestToPromise(store.get(id)));
  }

  async function saveRoutine(routine) {
    const savedRoutine = normalizeRoutine(routine);
    await useStore(ROUTINE_STORE, "readwrite", (store) => store.put(savedRoutine));
    return savedRoutine;
  }

  async function saveRoutineWithTodoChanges(routine, changes = {}) {
    const savedRoutine = normalizeRoutine(routine);
    const updates = Array.isArray(changes.updates) ? changes.updates : [];
    const deleteIds = Array.isArray(changes.deleteIds) ? changes.deleteIds : [];
    const additions = Array.isArray(changes.additions) ? changes.additions : [];
    const db = await openDB();
    const now = new Date().toISOString();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([ROUTINE_STORE, TODO_STORE], "readwrite");
      const routineStore = transaction.objectStore(ROUTINE_STORE);
      const todoStore = transaction.objectStore(TODO_STORE);
      const updatedTodos = updates.map((todo) => ({
        ...todo,
        updatedAt: now
      }));
      const addedTodos = additions.map((todo) => ({
        id: createId("todo"),
        date: String(todo.date || ""),
        title: String(todo.title || ""),
        details: typeof todo.details === "string" ? todo.details : "",
        subtasks: normalizeSubtasks(todo.subtasks),
        routineSubtaskIds: normalizeRoutineSubtaskIds(todo.routineSubtaskIds, todo.subtasks),
        status: "todo",
        time: String(todo.time || ""),
        isPriority: todo.isPriority === true,
        routineId: String(todo.routineId || ""),
        routineDate: String(todo.routineDate || todo.date || ""),
        createdByRoutine: todo.createdByRoutine === true,
        routineAutoGenerated: todo.routineAutoGenerated === true,
        createdAt: now,
        updatedAt: now
      }));

      let subtaskAddedCount = 0;
      let subtaskRemovedCount = 0;
      transaction.oncomplete = () => resolve({
        routine: savedRoutine,
        updatedTodos,
        addedTodos,
        subtaskAddedCount,
        subtaskRemovedCount,
        deletedCount: deleteIds.length
      });
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);

      let previousTemplates = [];
      const previousRoutineRequest = routineStore.get(savedRoutine.id);
      previousRoutineRequest.onsuccess = () => {
        previousTemplates = previousRoutineRequest.result?.subtasks || [];
      };
      routineStore.put(savedRoutine);
      if (changes.removeDraftId && changes.removeDraftId !== savedRoutine.id) routineStore.delete(changes.removeDraftId);
      deleteIds.forEach((id) => todoStore.delete(id));
      const existingRequest = todoStore.getAll();
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result;
        // Use the latest child edits inside this transaction, not a snapshot from the UI.
        updatedTodos.forEach(todo => {
          const index = existing.findIndex(item => item.id === todo.id);
          if (index < 0) return;
          const current = existing[index];
          const updated = {
            ...todo, subtasks: normalizeSubtasks(current.subtasks),
            routineSubtaskIds: normalizeRoutineSubtaskIds(current.routineSubtaskIds, current.subtasks)
          };
          existing[index] = updated;
          todoStore.put(updated);
        });
        if (typeof changes.syncSubtasksFromDate === "string" && changes.syncSubtasksFromDate) {
          existing.forEach((todo, index) => {
            if (todo.routineId !== savedRoutine.id || todo.status === "done"
              || !todo.date || todo.date < changes.syncSubtasksFromDate) return;
            const merged = mergeRoutineSubtasks(todo, savedRoutine.subtasks, previousTemplates);
            if (!merged.changed) return;
            const updated = { ...merged.todo, updatedAt: now };
            existing[index] = updated;
            todoStore.put(updated);
            subtaskAddedCount += merged.added;
            subtaskRemovedCount += merged.removed;
          });
        }
        addedTodos.forEach(todo => {
          if (todo.routineId && existing.some(item => item.routineId === todo.routineId && (item.routineDate || item.date) === todo.routineDate)) return;
          todoStore.add(todo);
          existing.push(todo);
        });
      };
    });
  }

  async function deleteRoutine(id) {
    await useStore(ROUTINE_STORE, "readwrite", (store) => store.delete(id));
  }

  async function getRoutineHistories(routineId) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(ROUTINE_HISTORY_STORE, "readonly");
      const index = transaction.objectStore(ROUTINE_HISTORY_STORE).index("routineId");
      const request = index.getAll(routineId);

      request.onsuccess = () => {
        const histories = request.result.sort((a, b) => b.doneDate.localeCompare(a.doneDate) || b.createdAt.localeCompare(a.createdAt));
        resolve(histories);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async function getAllRoutineHistories() {
    return useStore(ROUTINE_HISTORY_STORE, "readonly", (store) => requestToPromise(store.getAll()));
  }

  async function addRoutineHistory(routineId, doneDate, note = "") {
    const now = new Date().toISOString();
    const history = {
      id: createId("routine-history"),
      routineId,
      doneDate,
      note,
      createdAt: now
    };

    await useStore(ROUTINE_HISTORY_STORE, "readwrite", (store) => store.add(history));
    return history;
  }

  async function getBackupData() {
    const [todos, notes, routines, routineHistories, routineInputs] = await Promise.all([
      getAllTodos(),
      getAllNotes(),
      getAllRoutines(true),
      getAllRoutineHistories(),
      useStore(ROUTINE_INPUT_STORE, "readonly", store => requestToPromise(store.getAll()))
    ]);

    return {
      app: "今日メモTodo",
      version: 4,
      exportedAt: new Date().toISOString(),
      todos,
      notes,
      routines,
      routineHistories,
      routineInputs
    };
  }

  async function replaceAllData(backup) {
    const todos = Array.isArray(backup.todos) ? backup.todos : [];
    const notes = Array.isArray(backup.notes) ? backup.notes : [];
    const routines = Array.isArray(backup.routines) ? backup.routines : [];
    const routineHistories = Array.isArray(backup.routineHistories) ? backup.routineHistories : [];
    const routineInputs = Array.isArray(backup.routineInputs) ? backup.routineInputs : [];
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([TODO_STORE, NOTE_STORE, ROUTINE_STORE, ROUTINE_HISTORY_STORE, ROUTINE_INPUT_STORE], "readwrite");
      const todoStore = transaction.objectStore(TODO_STORE);
      const noteStore = transaction.objectStore(NOTE_STORE);
      const routineStore = transaction.objectStore(ROUTINE_STORE);
      const routineHistoryStore = transaction.objectStore(ROUTINE_HISTORY_STORE);
      const inputStore = transaction.objectStore(ROUTINE_INPUT_STORE);
      const now = new Date().toISOString();

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);

      todoStore.clear();
      noteStore.clear();
      routineStore.clear();
      routineHistoryStore.clear();
      inputStore.clear();
      routineInputs.forEach(input => { if (input && typeof input.id === 'string' && input.values && typeof input.values === 'object') inputStore.put({ id: input.id, values: input.values }); });

      todos.forEach((todo) => {
        if (todo && todo.id && todo.title) {
          todoStore.put({
            id: String(todo.id),
            date: typeof todo.date === "string" ? todo.date : "",
            title: String(todo.title),
            details: typeof todo.details === "string" ? todo.details : "",
            subtasks: normalizeSubtasks(todo.subtasks),
            routineSubtaskIds: normalizeRoutineSubtaskIds(todo.routineSubtaskIds, todo.subtasks),
            status: ["todo", "doing", "done"].includes(todo.status) ? todo.status : "todo",
            time: typeof todo.time === "string" ? todo.time : "",
            isPriority: todo.isPriority === true,
            routineId: typeof todo.routineId === "string" ? todo.routineId : "",
            routineDate: typeof todo.routineDate === "string" ? todo.routineDate : "",
            createdByRoutine: todo.createdByRoutine === true,
            ...(Object.prototype.hasOwnProperty.call(todo, "routineAutoGenerated")
              ? { routineAutoGenerated: todo.routineAutoGenerated === true }
              : {}),
            createdAt: todo.createdAt || now,
            updatedAt: todo.updatedAt || now
          });
        }
      });

      notes.forEach((note) => {
        if (note && note.id) {
          noteStore.put({
            id: String(note.id),
            title: String(note.title || "無題メモ"),
            body: String(note.body || ""),
            date: note.date || now.slice(0, 10),
            createdAt: note.createdAt || now,
            updatedAt: note.updatedAt || now
          });
        }
      });

      routines.forEach((routine) => {
        if (routine && routine.id && routine.title) {
          routineStore.put(normalizeRoutine(routine));
        }
      });

      routineHistories.forEach((history) => {
        if (history && history.id && history.routineId && history.doneDate) {
          routineHistoryStore.put({
            id: String(history.id),
            routineId: String(history.routineId),
            doneDate: String(history.doneDate),
            note: String(history.note || ""),
            createdAt: history.createdAt || now
          });
        }
      });
    });
  }

  window.TMTDB = {
    visibleTodos,
    changeTodoStatus,
    saveRoutineInputs,
    getRoutineInputs,
    deleteRoutineInputs,
    changeSubtask,
    reorderSubtasks,
    freshSubtasks,
    normalizeSubtasks,
    addRoutineHistory,
    addTodo,
    copyTodos,
    deleteNote,
    deleteRoutine,
    deleteTodo,
    deleteCompletedTodos,
    getAllNotes,
    getAllRoutineHistories,
    getAllRoutines,
    getAllTodos,
    getBackupData,
    getNote,
    getRoutine,
    getRoutineHistories,
    getTodo,
    getTodosByDate,
    getTodosByDateRange,
    getUndatedTodos,
    replaceAllData,
    saveNote,
    saveRoutine,
    saveRoutineWithTodoChanges,
    updateTodo
  };
})();

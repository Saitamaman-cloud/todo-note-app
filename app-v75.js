(function () {
  "use strict";

  const STATUS_LABELS = {
    todo: "未着手",
    doing: "対応中",
    done: "完了"
  };

  const STATUS_ORDER = ["todo", "doing", "done"];

  const REPEAT_LABELS = {
    daily: "毎日",
    everyNDays: "N日ごと",
    weekly: "毎週",
    monthly: "毎月",
    manual: "手動"
  };

  const WEEKDAYS = [
    { value: "Sun", label: "日", index: 0 },
    { value: "Mon", label: "月", index: 1 },
    { value: "Tue", label: "火", index: 2 },
    { value: "Wed", label: "水", index: 3 },
    { value: "Thu", label: "木", index: 4 },
    { value: "Fri", label: "金", index: 5 },
    { value: "Sat", label: "土", index: 6 }
  ];

  const DEFAULT_CATEGORIES = ["掃除", "洗濯", "ゴミ", "買い物", "ペット", "健康", "手続き", "家計", "車", "その他"];
  const ROUTINE_TODO_EXPANSION_DAYS = 90;
  const ROUTINE_TODO_EXPANSION_LIMIT = 60;
  const NOTE_EDITOR_MIN_HEIGHT = 160;
  const NOTE_EDITOR_MAX_HEIGHT = 720;
  const NOTE_EDITOR_EXPANDED_HEIGHT = 400;

  const state = {
    currentView: "home",
    selectedDate: getTodayString(),
    selectedTodoId: null,
    selectedTodo: null,
    isEditingTodo: false,
    todoEditAutoSaveTimer: null,
    noteResize: null,
    isTodoSelectMode: false,
    isCopyingTodos: false,
    selectedTodoIds: new Set(),
    todoMode: "dated",
    completedScroll: null,
    completedGroups: null,
    completedDisplay: getCompletedDisplay(),
    completedSelecting: false,
    completedIds: new Set(),
    completedBusy: false,
    calendarYear: new Date().getFullYear(),
    calendarMonth: new Date().getMonth() + 1,
    editingNoteId: null,
    editingNote: null,
    noteDisplayMode: getSavedNoteDisplayMode(),
    isSavingNote: false,
    editingRoutineId: null,
    editingRoutine: null,
    routineFormSubtasks: [],
    isSavingRoutineSubtasks: false,
    isDeletingRoutine: false,
    isSavingRoutine: false,
    routineFilter: "due",
    routineDisplayMode: getSavedRoutineDisplayMode(),
    routineCategoryFilter: "all"
  };

  const elements = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    renderAppShell();
    cacheElements();
    bindEvents();
    window.addEventListener('tmt-db-blocked', () => showMessage('更新のため、ほかに開いている「今日メモTodo」を閉じてください。', true));
    setSelectedDate(state.selectedDate);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("service-worker.js").then((registration) => {
        registration.update();
      }).catch(() => {
        showMessage("オフライン準備に失敗しました。通常利用はできます。", true);
      });
    }

    window.addEventListener("hashchange", handleRoute);
    let lastDay = getTodayString();
    let clockTimer;
    function refreshDay() {
      const date = getTodayString();
      clearTimeout(clockTimer);
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 50);
      clockTimer = setTimeout(refreshDay, Math.max(100, midnight.getTime() - Date.now()));
      if (date === lastDay) return;
      const previous = lastDay;
      lastDay = date;
      if (state.selectedDate === previous && !state.isTodoSelectMode) {
        const draftDate = elements.todoAddDateInput.value;
        setSelectedDate(date);
        if (draftDate && draftDate !== previous) elements.todoAddDateInput.value = draftDate;
      }
      if (state.currentView === "todo-detail") state.refreshSubtasks?.();
      if (state.currentView === "todo") renderTodo();
      if (state.currentView === "home") renderHome();
      if (state.currentView === "home-status") renderHomeStatus(location.hash.slice("#home-status-".length));
      if (state.currentView === "calendar") renderCalendar();
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshDay(); });
    window.addEventListener("pageshow", refreshDay);
    window.addEventListener("focus", refreshDay);
    refreshDay();
    handleRoute();
  }

  function renderAppShell() {
    document.title = "今日メモTodo";
    document.body.innerHTML = `
      <div class="app-shell">
        <header class="app-header">
          <div>
            <p class="app-kicker">個人用メモと今日の予定</p>
            <h1>今日メモTodo</h1>
          </div>
        </header>

        <main class="app-main" id="app">
          <p class="message" id="message" role="status" hidden></p>

          <section class="view is-active" id="view-home" aria-labelledby="home-title">
            <div class="section-heading">
              <div>
                <p class="muted">ホーム</p>
                <h2 id="home-title">今日の状況</h2>
              </div>
              <time class="date-pill" id="home-date"></time>
            </div>

            <div class="summary-grid" aria-label="今日の件数">
              <button type="button" class="summary-card" data-home-status="todo">
                <span class="summary-label">未着手</span>
                <strong id="count-todo">0</strong>
              </button>
              <button type="button" class="summary-card" data-home-status="doing">
                <span class="summary-label">対応中</span>
                <strong id="count-doing">0</strong>
              </button>
              <button type="button" class="summary-card" data-home-status="done">
                <span class="summary-label">完了</span>
                <strong id="count-done">0</strong>
              </button>
              <button type="button" class="summary-card" data-home-status="routines">
                <span class="summary-label">ルーチン</span>
                <strong id="count-routines-due">0</strong>
              </button>
            </div>

            <div class="panel">
              <div class="panel-title">
                <h3>今日やるルーチン</h3>
                <button class="text-button" type="button" data-go="routines">一覧へ</button>
              </div>
              <div class="list" id="home-routines"></div>
            </div>

            <div class="panel">
              <div class="panel-title">
                <h3>最近更新したメモ</h3>
                <button class="text-button" type="button" data-go="notes">すべて見る</button>
              </div>
              <div class="list" id="recent-notes"></div>
            </div>
          </section>

          <section class="view" id="view-todo" aria-labelledby="todo-title">
            <div class="section-heading">
              <div>
                <p class="muted">ToDo</p>
                <h2 id="todo-title">日付ごとのやること</h2>
              </div>
            </div>

            <div class="todo-mode-switch" role="tablist" aria-label="ToDoの表示切り替え">
              <button class="todo-mode-button is-active" type="button" id="todo-mode-dated" role="tab" aria-selected="true">日付ごと</button>
              <button class="todo-mode-button" type="button" id="todo-mode-undated" role="tab" aria-selected="false">日程未定</button>
              <button class="todo-mode-button" type="button" id="todo-mode-completed" role="tab" aria-selected="false">完了済み一覧</button>
            </div>

            <div id="todo-dated-controls">
              <label class="field-label" for="todo-date">日付</label>
              <input class="input" id="todo-date" type="date">

              <div class="todo-bulk-toolbar" aria-label="ToDoの一括操作">
                <button class="secondary-button compact" type="button" id="todo-select-mode">ToDo項目選択</button>
                <button class="secondary-button compact" type="button" id="todo-start-all">未着手を対応中へ</button>
              </div>

              <div class="todo-select-panel" id="todo-select-panel" hidden>
                <div class="todo-select-heading">
                  <p id="todo-selected-count">選択 0件</p>
                </div>
                <p id="todo-copy-only-hint" role="status" hidden>継続中のToDoを含む場合はコピーのみできます。移動や削除などは開始日から行ってください。</p>
                <button class="secondary-button" type="button" id="todo-select-all">すべて選択</button>
                <label class="field-label compact-label todo-copy-date-label" for="todo-copy-date-input">コピー先日付</label>
                <input class="input" id="todo-copy-date-input" type="date">
                <div class="todo-select-actions">
                  <button class="primary-button" type="button" id="todo-copy-selected">コピーする</button>
                  <button class="secondary-button" type="button" id="todo-move-selected">移動する</button>
                </div>
                <button class="secondary-button" type="button" id="todo-select-cancel">キャンセル</button>
                <div class="todo-select-status-zone">
                  <button class="secondary-button" type="button" id="todo-revert-selected">戻る</button>
                  <button class="secondary-button" type="button" id="todo-advance-selected">進める</button>
                </div>
                <div class="todo-select-priority-zone">
                  <button class="priority-button" type="button" id="todo-prioritize-selected">優先にする</button>
                  <button class="secondary-button" type="button" id="todo-unprioritize-selected">優先を解除</button>
                </div>
                <button class="secondary-button" type="button" id="todo-routine-selected" hidden>ルーチンとして登録</button>
                <div class="todo-select-danger-zone">
                  <button class="danger-button" type="button" id="todo-delete-selected">選択したToDoを削除</button>
                </div>
              </div>

              <form class="add-form todo-add-form" id="todo-form">
                <div class="todo-add-date">
                  <label class="field-label compact-label" for="todo-add-date-input">日付</label>
                  <input class="input" id="todo-add-date-input" type="date">
                </div>
                <div class="todo-add-time">
                  <label class="field-label compact-label" for="todo-time-input">時刻</label>
                  <input class="input" id="todo-time-input" type="time">
                </div>
                <div class="todo-add-title">
                  <label class="field-label compact-label" for="todo-title-input">ToDo</label>
                  <input class="input" id="todo-title-input" type="text" autocomplete="off" placeholder="今日やることを入力">
                </div>
              </form>
              <div class="todo-create-actions">
                <div class="todo-draft" id="todo-form-subtasks"></div>
                <button class="primary-button" type="submit" form="todo-form">追加</button>
              </div>
            </div>

            <div id="todo-undated-controls" hidden>
              <form class="add-form todo-undated-form" id="todo-undated-form">
                <div>
                  <label class="field-label compact-label" for="todo-undated-title-input">やること</label>
                  <input class="input" id="todo-undated-title-input" type="text" autocomplete="off" placeholder="日程未定のやることを入力">
                </div>
              </form>
              <div class="todo-create-actions">
                <div class="todo-draft" id="todo-undated-form-subtasks"></div>
                <button class="primary-button" type="submit" form="todo-undated-form">追加</button>
              </div>
            </div>

            <div id="completed-controls" hidden>
              <div class="completed-filters">
                <input type="search" class="input" id="completed-search" placeholder="タイトルで検索" aria-label="完了済みのタイトルで検索" autocomplete="off">
                <select class="select" id="completed-sort" aria-label="完了済みの並び順">
                  <option value="date">予定日順</option>
                  <option value="title">名前順</option>
                </select>
              </div>
              <div class="completed-toolbar">
                <div role="group" aria-label="完了済みの表示">
                  <button type="button" id="completed-title">タイトルのみ</button>
                  <button type="button" id="completed-detail">詳細表示</button>
                </div>
                <button class="secondary-button" type="button" id="completed-select">複数選択</button>
              </div>
              <p class="completed-summary" id="completed-summary" role="status"></p>
            </div>
            <div class="list" id="todo-list"></div>
            <div id="completed-actions" hidden>
              <strong id="completed-count" role="status"></strong>
              <button type="button" class="primary-button" id="completed-copy">コピー</button>
              <button type="button" class="danger-button" id="completed-delete">削除</button>
              <button type="button" class="text-button" id="completed-cancel">取消</button>
            </div>
          </section>

          <section class="view" id="view-todo-detail" aria-labelledby="todo-detail-heading">
            <div class="section-heading">
              <div>
                <p class="muted">ToDo詳細</p>
                <h2 id="todo-detail-heading">ToDoを確認</h2>
              </div>
              <button class="secondary-button compact" type="button" id="back-to-todo-list">一覧へ戻る</button>
            </div>

            <div class="todo-detail-card">
              <div id="todo-detail-display">
                <p class="todo-detail-title" id="todo-detail-title"></p>
                <div class="todo-detail-status-line">
                  <span>日付</span>
                  <span class="todo-detail-date" id="todo-detail-date"></span>
                </div>
                <div class="todo-detail-status-line">
                  <span>予定時刻</span>
                  <span class="todo-detail-time" id="todo-detail-time"></span>
                </div>
                <div class="todo-detail-status-line">
                  <span>現在のステータス</span>
                  <span class="status-badge" id="todo-detail-status"></span>
                </div>

                <button class="secondary-button wide todo-edit-open" type="button" id="todo-detail-edit">編集</button>

                <div class="todo-detail-actions">
                  <button class="secondary-button" type="button" id="todo-detail-back">戻す</button>
                  <button class="primary-button" type="button" id="todo-detail-next">進める</button>
                </div>

                <button class="secondary-button wide" type="button" id="todo-detail-routine">ルーチンとして登録</button>
                <div class="danger-zone todo-detail-delete-zone">
                  <button class="danger-button wide" type="button" id="todo-detail-delete">このToDoを削除</button>
                </div>
              </div>

              <div class="todo-edit-panel" id="todo-edit-panel" hidden>
                <label class="field-label" for="todo-edit-date-input">日付（空欄で日程未定）</label>
                <input class="input" id="todo-edit-date-input" type="date">

                <label class="field-label" for="todo-edit-time-input">時刻</label>
                <input class="input" id="todo-edit-time-input" type="time">

                <label class="field-label" for="todo-edit-title-input">内容</label>
                <input class="input" id="todo-edit-title-input" type="text" autocomplete="off" placeholder="ToDoの内容">

                <div class="todo-edit-actions">
                  <button class="secondary-button wide" type="button" id="todo-edit-cancel">編集を終了</button>
                </div>
              </div>
            </div>
            <section class="panel subtask-panel" aria-labelledby="todo-subtasks-heading">
              <h3 id="todo-subtasks-heading">サブToDo</h3>
              <div id="todo-subtasks"></div>
            </section>
            <form id="todo-details-form" class="panel">
              <div class="section-heading">
                <label class="field-label" for="todo-details-input">詳細メモ</label>
                <button class="primary-button compact" type="submit" id="todo-details-save">メモを保存</button>
              </div>
              <textarea class="textarea" id="todo-details-input" rows="7" placeholder="作業の手順、注意点、用意するものなど"></textarea>
              <p class="muted" id="todo-details-save-status" role="status" aria-live="polite"></p>
            </form>
          </section>

          <section class="view" id="view-calendar" aria-labelledby="calendar-title">
            <div class="section-heading">
              <div>
                <p class="muted">カレンダー</p>
                <h2 id="calendar-title">予定のある日</h2>
              </div>
              <button class="danger-button compact" type="button" id="calendar-delete-month-todos">月の削除</button>
            </div>

            <div class="calendar-toolbar">
              <button class="secondary-button compact" type="button" id="calendar-prev">前月</button>
              <button class="secondary-button compact" type="button" id="calendar-today">今月</button>
              <button class="secondary-button compact" type="button" id="calendar-next">次月</button>
            </div>

            <div class="calendar-panel">
              <h3 class="calendar-month" id="calendar-month-label"></h3>
              <div class="calendar-weekdays" aria-hidden="true">
                <span>日</span><span>月</span><span>火</span><span>水</span><span>木</span><span>金</span><span>土</span>
              </div>
              <div class="calendar-grid" id="calendar-grid"></div>
            </div>
          </section>

          <section class="view" id="view-home-status" aria-labelledby="home-status-title">
            <div class="section-heading">
              <h2 id="home-status-title">今日のToDo</h2>
              <button type="button" class="secondary-button compact" data-go="home">ホームへ</button>
            </div>
            <p id="home-status-date" class="muted"></p>
            <div id="home-status-list" class="list"></div>
          </section>
          <section class="view" id="view-notes" aria-labelledby="notes-title">
            <div class="section-heading">
              <div>
                <p class="muted">メモ</p>
                <h2 id="notes-title">メモ一覧</h2>
              </div>
              <button class="primary-button compact" type="button" id="new-note-button">新規</button>
            </div>

            <label class="sr-only" for="note-search">メモ検索</label>
            <input class="input" id="note-search" type="search" placeholder="タイトルと本文を検索">

            <div class="note-display-control">
              <label for="note-display-mode">一覧の表示</label>
              <select class="input" id="note-display-mode">
                <option value="preview">タイトルと本文</option>
                <option value="title">タイトルのみ</option>
              </select>
            </div>

            <div class="list" id="note-list"></div>
          </section>

          <section class="view" id="view-editor" aria-labelledby="editor-title">
            <div class="section-heading note-editor-toolbar">
              <div>
                <p class="muted">メモ編集</p>
                <h2 id="editor-title">メモを書く</h2>
              </div>
              <div class="note-editor-actions">
                <button class="primary-button compact" type="button" id="save-note-button">保存</button>
                <button class="secondary-button compact" type="button" id="back-to-notes">リスト</button>
              </div>
            </div>

            <dialog id="note-save-dialog" class="note-save-dialog" aria-labelledby="note-save-question" aria-describedby="note-save-description">
              <h3 id="note-save-question">保存しますか？</h3>
              <p id="note-save-description">「はい」は保存してリストへ戻ります。「いいえ」は今回の編集を保存せずに戻ります。</p>
              <p id="note-save-error" role="alert" hidden></p>
              <div class="button-row">
                <button class="primary-button" type="button" id="note-save-yes">はい</button>
                <button class="secondary-button" type="button" id="note-save-no">いいえ</button>
                <button class="secondary-button" type="button" id="note-save-cancel">編集を続ける</button>
              </div>
            </dialog>
            <label class="field-label" for="note-title-input">タイトル</label>
            <input class="input" id="note-title-input" type="text" placeholder="タイトル">

            <label class="field-label" for="note-body-input">本文</label>
            <div class="note-body-resize">
              <textarea class="textarea" id="note-body-input" placeholder="自由にメモを書く"></textarea>
              <button class="note-resize-handle" type="button" id="note-resize-handle" aria-label="メモ欄の高さを変更" title="メモ欄の高さを変更"><span aria-hidden="true">↘</span></button>
            </div>

            <div class="button-row">
              <button class="danger-button" type="button" id="delete-note-button">削除</button>
            </div>
          </section>

          <section class="view" id="view-routines" aria-labelledby="routines-title">
            <div class="section-heading">
              <div>
                <p class="muted">生活ルーチン</p>
                <h2 id="routines-title">ルーチン一覧</h2>
              </div>
              <button class="primary-button compact" type="button" id="new-routine-button">新規</button>
            </div>

            <div class="panel">
              <div class="panel-title">
                <h3>今日やるルーチン</h3>
                <button class="text-button" type="button" id="add-all-due-todos">すべてToDoへ</button>
              </div>
              <div class="list" id="due-routine-list"></div>
            </div>

            <div class="routine-filter-grid">
              <div>
                <label class="field-label compact-label" for="routine-display-mode">一覧の表示</label>
                <select class="select" id="routine-display-mode">
                  <option value="detail">詳細表示</option>
                  <option value="title">タイトルのみ</option>
                </select>
              </div>
              <div>
                <label class="field-label compact-label" for="routine-filter">表示</label>
                <select class="select" id="routine-filter">
                  <option value="due">今日やる</option>
                  <option value="overdue">期限超過</option>
                  <option value="active">有効</option>
                  <option value="inactive">無効</option>
                  <option value="all">すべて</option>
                </select>
              </div>
              <div>
                <label class="field-label compact-label" for="routine-category-filter">カテゴリ</label>
                <select class="select" id="routine-category-filter"></select>
              </div>
            </div>

            <section class="panel" id="routine-drafts-panel" hidden>
              <h3>作成・編集途中</h3>
              <div class="list" id="routine-drafts-list"></div>
            </section>
            <div class="list" id="routine-list"></div>
          </section>

          <section class="view" id="view-routine-review" aria-labelledby="routine-review-title">
            <div class="section-heading">
              <h2 id="routine-review-title">内容確認・サブToDo</h2>
              <button class="secondary-button compact" type="button" data-go="routines">一覧へ</button>
            </div>
            <p class="muted">作成途中の内容は保存済みです。「登録する」を押すとToDoへ反映します。</p>
            <div class="panel">
              <h3 id="routine-review-name"></h3>
              <p id="routine-review-summary"></p>
              <p class="routine-end-warning" id="routine-review-warning" role="status" hidden></p>
              <button class="secondary-button" type="button" id="routine-review-edit">基本設定を編集</button>
            </div>
            <section class="panel subtask-panel">
              <h3>サブToDo（任意）</h3>
              <p class="muted">登録すると、今日以降の未完了ToDoにもサブToDoの追加・削除を反映します。各日で個別に追加した項目と、残る項目の編集内容・チェック状態は保持します。過去と完了済みのToDoは変更しません。</p>
              <div id="routine-subtasks"></div>
            </section>
            <div class="button-row">
              <button class="primary-button" type="button" id="routine-review-register">登録する</button>
              <button class="secondary-button" type="button" id="routine-review-discard">途中の内容を破棄</button>
            </div>
          </section>

          <section class="view" id="view-routine-editor" aria-labelledby="routine-editor-title">
            <div class="section-heading">
              <div>
                <p class="muted">ルーチン編集</p>
                <h2 id="routine-editor-title">ルーチンを作成</h2>
              </div>
              <button class="secondary-button compact" type="button" id="back-to-routines">戻る</button>
            </div>

            <p class="field-help" id="routine-from-todo-hint" hidden>元のToDoは残ります。繰り返しと開始日を選び、内容確認後に「登録する」を押してください。各日のサブToDoは未完了で始まります。</p>
            <form class="routine-editor-card" id="routine-form">
              <div class="form-grid">
                <div class="full">
                  <label class="field-label" for="routine-title-input">ルーチン名</label>
                  <input class="input" id="routine-title-input" type="text" autocomplete="off" placeholder="ゴミ出し、洗濯、風呂掃除など">
                </div>

                <div>
                  <label class="field-label" for="routine-category-select">カテゴリ</label>
                  <select class="select" id="routine-category-select"></select>
                </div>

                <div>
                  <label class="field-label" for="routine-category-custom">カテゴリ自由入力</label>
                  <input class="input" id="routine-category-custom" type="text" autocomplete="off" placeholder="任意">
                </div>

                <div class="full">
                  <label class="field-label" for="routine-description-input">説明</label>
                  <textarea class="textarea" id="routine-description-input" placeholder="補足メモ"></textarea>
                </div>

                <div>
                  <label class="field-label" for="routine-repeat-type">繰り返し</label>
                  <select class="select" id="routine-repeat-type">
                    <option value="daily">毎日</option>
                    <option value="everyNDays">N日ごと</option>
                    <option value="weekly">毎週（曜日を選択）</option>
                    <option value="monthly">毎月</option>
                    <option value="manual">手動</option>
                  </select>
                </div>

                <div>
                  <label class="field-label" for="routine-next-date-input">開始日 / 次回予定日</label>
                  <input class="input" id="routine-next-date-input" type="date">
                </div>

                <div>
                  <label class="field-label" for="routine-end-date-input">終了日</label>
                  <input class="input" id="routine-end-date-input" type="date">
                  <p class="field-help">空欄なら最大60件・90日先まで作成し、利用中に順次補充します。</p>
                  <p class="routine-end-warning" id="routine-end-warning" role="status" hidden></p>
                </div>

                <div class="conditional-field" id="routine-interval-group">
                  <label class="field-label" for="routine-interval-input">N日ごと</label>
                  <input class="input" id="routine-interval-input" type="number" min="1" step="1" value="7">
                </div>

                <div class="conditional-field full" id="routine-weekly-group">
                  <p class="field-label" id="routine-weekday-label">毎週の実施曜日（複数選択）</p>
                  <p class="field-help">曜日を選ぶと「毎週」に切り替わります。選んだ曜日だけにToDoを作ります。</p>
                  <div class="routine-checkbox-grid" id="routine-weekday-list"></div>
                  <button class="secondary-button compact" type="button" id="routine-weekdays-preset">平日（月〜金）を選ぶ</button>
                  <p class="field-help" id="routine-weekday-summary" role="status"></p>
                </div>

                <div class="conditional-field" id="routine-monthly-group">
                  <label class="field-label" for="routine-day-month-input">毎月指定日</label>
                  <input class="input" id="routine-day-month-input" type="number" min="1" max="31" step="1" value="1">
                </div>

                <div>
                  <label class="field-label" for="routine-time-input">予定時刻</label>
                  <input class="input" id="routine-time-input" type="time">
                </div>

                <div>
                  <label class="field-label" for="routine-last-done-input">最終実施日</label>
                  <input class="input" id="routine-last-done-input" type="date">
                </div>

                <div class="full">
                  <label class="switch-row">
                    <input id="routine-active-input" type="checkbox" checked>
                    有効
                  </label>
                </div>

                <div class="full">
                  <label class="switch-row">
                    <input id="routine-auto-todo-input" type="checkbox">
                    保存時に予定日のToDoへ追加する
                  </label>
                  <p class="field-help">編集して保存すると、今日以降の未着手ToDoを新しい日時へ同期します。過去・対応中・完了済みは削除しません。</p>
                </div>
              </div>

            </form>
            <section class="panel subtask-panel" aria-labelledby="routine-form-subtasks-heading">
              <h3 id="routine-form-subtasks-heading">サブToDo（任意）</h3>
              <p class="muted">ルーチンと一緒に登録できます。サブToDoの追加・削除は、今日以降の未完了ToDoにも反映します。空のままでも登録できます。</p>
              <div id="routine-form-subtasks"></div>
            </section>
              <div class="routine-editor-actions">
                <button class="primary-button" type="submit" form="routine-form" id="routine-submit-button">内容確認へ（サブToDoも保存）</button>
                <button class="secondary-button" type="button" id="routine-cancel-button">キャンセル</button>
              </div>

              <div class="routine-danger-actions">
                <button class="secondary-button" type="button" id="routine-toggle-active-button">無効化</button>
                <button class="danger-button" type="button" id="routine-delete-button">削除</button>
              </div>

            <div class="panel routine-history-section" id="routine-history-section" hidden>
              <div class="panel-title">
                <h3>実施履歴</h3>
              </div>
              <div class="routine-history-list" id="routine-history-list"></div>
            </div>
          </section>

          <section class="view" id="view-settings" aria-labelledby="settings-title">
            <div class="section-heading">
              <div>
                <p class="muted">設定</p>
                <h2 id="settings-title">バックアップと情報</h2>
              </div>
            </div>

            <div class="settings-actions">
              <button class="primary-button wide" type="button" id="export-button">バックアップ出力</button>
              <button class="secondary-button wide" type="button" id="import-button">バックアップ復元</button>
              <input id="import-file" type="file" accept="application/json,.json" hidden>
            </div>

            <div class="info-box">
              <h3>アプリ情報</h3>
              <p>今日メモTodoは、ToDo、複数ページのメモ、生活ルーチンを端末内に保存する軽量PWAです。</p>
              <p>保存先はこのブラウザのIndexedDBです。ログインやクラウド同期はありません。</p>
              <p>ルーチンと実施履歴もバックアップに含まれます。古いバックアップにルーチンがなくても復元できます。</p>
            </div>
          </section>
        </main>

        <nav class="bottom-nav" aria-label="メインナビゲーション">
          <button class="nav-button is-active" type="button" data-go="home"><span aria-hidden="true">⌂</span><span>ホーム</span></button>
          <button class="nav-button" type="button" data-go="todo"><span aria-hidden="true">✓</span><span>ToDo</span></button>
          <button class="nav-button" type="button" data-go="calendar"><span aria-hidden="true">□</span><span>カレンダー</span></button>
          <button class="nav-button" type="button" data-go="notes"><span aria-hidden="true">✎</span><span>メモ</span></button>
          <button class="nav-button" type="button" data-go="routines"><span aria-hidden="true">↻</span><span>ルーチン</span></button>
          <button class="nav-button" type="button" data-go="settings"><span aria-hidden="true">⚙</span><span>設定</span></button>
        </nav>
      </div>
    `;
  }

  function cacheElements() {
    elements.message = document.getElementById("message");
    elements.views = document.querySelectorAll(".view");
    elements.navButtons = document.querySelectorAll("[data-go]");
    elements.homeDate = document.getElementById("home-date");
    elements.countTodo = document.getElementById("count-todo");
    elements.countDoing = document.getElementById("count-doing");
    elements.countDone = document.getElementById("count-done");
    elements.countRoutinesDue = document.getElementById("count-routines-due");
    elements.homeRoutines = document.getElementById("home-routines");
    elements.recentNotes = document.getElementById("recent-notes");
    elements.todoTitle = document.getElementById("todo-title");
    elements.todoModeDated = document.getElementById("todo-mode-dated");
    elements.todoModeUndated = document.getElementById("todo-mode-undated");
    elements.todoModeCompleted = document.getElementById("todo-mode-completed");
    elements.completedControls = document.getElementById("completed-controls");
    elements.completedSearch = document.getElementById("completed-search");
    elements.completedSort = document.getElementById("completed-sort");
    elements.completedTitle = document.getElementById("completed-title");
    elements.completedDetail = document.getElementById("completed-detail");
    elements.completedSelect = document.getElementById("completed-select");
    elements.completedActions = document.getElementById("completed-actions");
    elements.completedCount = document.getElementById("completed-count");
    elements.completedCopy = document.getElementById("completed-copy");
    elements.completedDelete = document.getElementById("completed-delete");
    elements.completedCancel = document.getElementById("completed-cancel");
    elements.completedSummary = document.getElementById("completed-summary");
    elements.todoDatedControls = document.getElementById("todo-dated-controls");
    elements.todoUndatedControls = document.getElementById("todo-undated-controls");
    elements.todoDate = document.getElementById("todo-date");
    elements.todoForm = document.getElementById("todo-form");
    elements.todoUndatedForm = document.getElementById("todo-undated-form");
    elements.todoUndatedTitleInput = document.getElementById("todo-undated-title-input");
    elements.todoAddDateInput = document.getElementById("todo-add-date-input");
    elements.todoTimeInput = document.getElementById("todo-time-input");
    elements.todoTitleInput = document.getElementById("todo-title-input");
    elements.todoSelectMode = document.getElementById("todo-select-mode");
    elements.todoStartAll = document.getElementById("todo-start-all");
    elements.todoSelectPanel = document.getElementById("todo-select-panel");
    elements.todoCopyOnlyHint = document.getElementById("todo-copy-only-hint");
    elements.todoSelectedCount = document.getElementById("todo-selected-count");
    elements.todoSelectAll = document.getElementById("todo-select-all");
    elements.todoCopyDateInput = document.getElementById("todo-copy-date-input");
    elements.todoCopySelected = document.getElementById("todo-copy-selected");
    elements.todoMoveSelected = document.getElementById("todo-move-selected");
    elements.todoRevertSelected = document.getElementById("todo-revert-selected");
    elements.todoAdvanceSelected = document.getElementById("todo-advance-selected");
    elements.todoPrioritizeSelected = document.getElementById("todo-prioritize-selected");
    elements.todoUnprioritizeSelected = document.getElementById("todo-unprioritize-selected");
    elements.todoDeleteSelected = document.getElementById("todo-delete-selected");
    elements.todoSelectCancel = document.getElementById("todo-select-cancel");
    elements.todoList = document.getElementById("todo-list");
    elements.backToTodoList = document.getElementById("back-to-todo-list");
    elements.todoDetailHeading = document.getElementById("todo-detail-heading");
    elements.todoDetailDisplay = document.getElementById("todo-detail-display");
    elements.todoDetailTitle = document.getElementById("todo-detail-title");
    elements.todoDetailDate = document.getElementById("todo-detail-date");
    elements.todoDetailTime = document.getElementById("todo-detail-time");
    elements.todoDetailStatus = document.getElementById("todo-detail-status");
    elements.todoDetailEdit = document.getElementById("todo-detail-edit");
    elements.todoDetailBack = document.getElementById("todo-detail-back");
    elements.todoDetailNext = document.getElementById("todo-detail-next");
    elements.todoDetailDelete = document.getElementById("todo-detail-delete");
    elements.todoEditPanel = document.getElementById("todo-edit-panel");
    elements.todoEditDateInput = document.getElementById("todo-edit-date-input");
    elements.todoEditTimeInput = document.getElementById("todo-edit-time-input");
    elements.todoEditTitleInput = document.getElementById("todo-edit-title-input");
    elements.todoEditCancel = document.getElementById("todo-edit-cancel");
    elements.calendarPrev = document.getElementById("calendar-prev");
    elements.calendarToday = document.getElementById("calendar-today");
    elements.calendarNext = document.getElementById("calendar-next");
    elements.calendarDeleteMonthTodos = document.getElementById("calendar-delete-month-todos");
    elements.calendarMonthLabel = document.getElementById("calendar-month-label");
    elements.calendarGrid = document.getElementById("calendar-grid");
    elements.newNoteButton = document.getElementById("new-note-button");
    elements.noteSearch = document.getElementById("note-search");
    elements.noteDisplayMode = document.getElementById("note-display-mode");
    elements.noteDisplayMode.value = state.noteDisplayMode;
    elements.noteSaveDialog = document.getElementById("note-save-dialog");
    elements.noteSaveYes = document.getElementById("note-save-yes");
    elements.noteSaveNo = document.getElementById("note-save-no");
    elements.noteSaveCancel = document.getElementById("note-save-cancel");
    elements.noteSaveError = document.getElementById("note-save-error");
    elements.noteList = document.getElementById("note-list");
    elements.backToNotes = document.getElementById("back-to-notes");
    elements.noteTitleInput = document.getElementById("note-title-input");
    elements.noteBodyInput = document.getElementById("note-body-input");
    elements.noteResizeHandle = document.getElementById("note-resize-handle");
    elements.saveNoteButton = document.getElementById("save-note-button");
    elements.deleteNoteButton = document.getElementById("delete-note-button");
    elements.newRoutineButton = document.getElementById("new-routine-button");
    elements.addAllDueTodos = document.getElementById("add-all-due-todos");
    elements.dueRoutineList = document.getElementById("due-routine-list");
    elements.routineFilter = document.getElementById("routine-filter");
    elements.routineDisplayMode = document.getElementById("routine-display-mode");
    elements.routineCategoryFilter = document.getElementById("routine-category-filter");
    elements.routineList = document.getElementById("routine-list");
    elements.backToRoutines = document.getElementById("back-to-routines");
    elements.routineForm = document.getElementById("routine-form");
    elements.routineEditorTitle = document.getElementById("routine-editor-title");
    elements.routineTitleInput = document.getElementById("routine-title-input");
    elements.routineCategorySelect = document.getElementById("routine-category-select");
    elements.routineCategoryCustom = document.getElementById("routine-category-custom");
    elements.routineDescriptionInput = document.getElementById("routine-description-input");
    elements.routineRepeatType = document.getElementById("routine-repeat-type");
    elements.routineNextDateInput = document.getElementById("routine-next-date-input");
    elements.routineEndDateInput = document.getElementById("routine-end-date-input");
    elements.routineIntervalGroup = document.getElementById("routine-interval-group");
    elements.routineIntervalInput = document.getElementById("routine-interval-input");
    elements.routineWeeklyGroup = document.getElementById("routine-weekly-group");
    elements.routineWeekdayList = document.getElementById("routine-weekday-list");
    elements.routineMonthlyGroup = document.getElementById("routine-monthly-group");
    elements.routineDayMonthInput = document.getElementById("routine-day-month-input");
    elements.routineTimeInput = document.getElementById("routine-time-input");
    elements.routineLastDoneInput = document.getElementById("routine-last-done-input");
    elements.routineActiveInput = document.getElementById("routine-active-input");
    elements.routineAutoTodoInput = document.getElementById("routine-auto-todo-input");
    elements.routineCancelButton = document.getElementById("routine-cancel-button");
    elements.routineToggleActiveButton = document.getElementById("routine-toggle-active-button");
    elements.routineDeleteButton = document.getElementById("routine-delete-button");
    elements.routineHistorySection = document.getElementById("routine-history-section");
    elements.routineHistoryList = document.getElementById("routine-history-list");
    elements.exportButton = document.getElementById("export-button");
    elements.importButton = document.getElementById("import-button");
    elements.importFile = document.getElementById("import-file");
  }

  function bindEvents() {
    document.getElementById('routine-review-register').addEventListener('click', finalizeRoutineDraft);
    document.getElementById('routine-review-edit').addEventListener('click', () => navigate(`routine-${state.editingRoutineId}`));
    document.getElementById('routine-review-discard').addEventListener('click', () => discardRoutineDraft(state.editingRoutineId));
    elements.routineForm.addEventListener('input', stashRoutineInputs);
    elements.routineForm.addEventListener('change', stashRoutineInputs);
    elements.routineForm.addEventListener('input', updateRoutineEndWarning);
    elements.routineForm.addEventListener('change', updateRoutineEndWarning);
    document.getElementById('todo-details-form').addEventListener('submit', handleSaveTodoDetails);
    document.getElementById('todo-details-input').addEventListener('input', () => {
      document.getElementById('todo-details-save-status').textContent = '未保存の変更があります';
    });
    document.querySelectorAll('[data-home-status]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.homeStatus === 'routines') {
          state.routineFilter = 'due';
          state.routineCategoryFilter = 'all';
          elements.routineCategoryFilter.value = 'all';
          navigate('routines');
        } else {
          navigate(`home-status-${button.dataset.homeStatus}`);
        }
      });
    });
    document.getElementById('home-status-list').addEventListener('click', handleTodoOpen);
    elements.navButtons.forEach((button) => {
      button.addEventListener("click", () => navigate(button.dataset.go));
    });

    elements.todoDate.addEventListener("change", () => {
      setSelectedDate(elements.todoDate.value || getTodayString());
      renderTodo();
    });
    elements.todoModeDated.addEventListener("click", () => setTodoMode("dated"));
    elements.todoModeUndated.addEventListener("click", () => setTodoMode("undated"));
    elements.todoModeCompleted.addEventListener("click", () => setTodoMode("completed"));
    bindCompletedControls();
    elements.completedCancel.addEventListener("click", () => elements.completedSelect.click());
    elements.completedSearch.addEventListener("input", filterCompletedTodos);
    elements.completedSort.addEventListener("change", filterCompletedTodos);
    bindTodoCreation(elements.todoForm, elements.todoTitleInput, true);
    bindTodoCreation(elements.todoUndatedForm, elements.todoUndatedTitleInput, false);
    elements.todoSelectMode.addEventListener("click", enterTodoSelectMode);
    elements.todoSelectAll.addEventListener("click", selectAllTodos);
    elements.todoStartAll.addEventListener("click", startAllTodoItems);
    elements.todoCopySelected.addEventListener("click", copySelectedTodos);
    elements.todoMoveSelected.addEventListener("click", moveSelectedTodosToDate);
    elements.todoRevertSelected.addEventListener("click", revertSelectedTodos);
    elements.todoAdvanceSelected.addEventListener("click", advanceSelectedTodos);
    elements.todoPrioritizeSelected.addEventListener("click", () => setSelectedTodosPriority(true));
    elements.todoUnprioritizeSelected.addEventListener("click", () => setSelectedTodosPriority(false));
    elements.todoRoutineSelected = document.getElementById("todo-routine-selected");
    elements.todoRoutineSelected.addEventListener("click", () => {
      if (state.selectedTodoIds.size === 1) openTodoRoutine([...state.selectedTodoIds][0]);
    });
    elements.todoDetailRoutine = document.getElementById("todo-detail-routine");
    elements.todoDetailRoutine.addEventListener("click", () => {
      if (document.getElementById("todo-details-input").value !== (state.selectedTodo?.details || "") ||
          document.querySelector("#todo-subtasks .subtask-add-form input")?.value.trim()) {
        showMessage("入力中の詳細メモやサブToDoを保存してから開いてください。", true);
        return;
      }
      openTodoRoutine(state.selectedTodoId);
    });
    elements.todoDeleteSelected.addEventListener("click", deleteSelectedTodos);
    elements.todoSelectCancel.addEventListener("click", () => {
      clearTodoSelection();
      renderTodo();
    });
    elements.todoList.addEventListener("click", handleTodoOpen);
    elements.backToTodoList.addEventListener("click", () => navigate("todo"));
    elements.todoDetailEdit.addEventListener("click", startTodoEdit);
    elements.todoDetailBack.addEventListener("click", () => handleTodoDetailAction("back"));
    elements.todoDetailNext.addEventListener("click", () => handleTodoDetailAction("next"));
    elements.todoDetailDelete.addEventListener("click", () => handleTodoDetailAction("delete"));
    elements.todoEditDateInput.addEventListener("change", () => {
      syncTodoEditTimeState();
      autoSaveTodoEdit();
    });
    elements.todoEditTimeInput.addEventListener("change", autoSaveTodoEdit);
    elements.todoEditTitleInput.addEventListener("input", scheduleTodoEditAutoSave);
    elements.todoEditCancel.addEventListener("click", finishTodoEdit);
    elements.calendarPrev.addEventListener("click", () => moveCalendarMonth(-1));
    elements.calendarToday.addEventListener("click", showCurrentCalendarMonth);
    elements.calendarNext.addEventListener("click", () => moveCalendarMonth(1));
    elements.calendarDeleteMonthTodos.addEventListener("click", deleteCalendarMonthTodos);
    elements.calendarGrid.addEventListener("click", handleCalendarDateClick);
    elements.newNoteButton.addEventListener("click", () => navigate("note-new"));
    elements.noteSearch.addEventListener("input", renderNotes);
    elements.noteList.addEventListener("click", handleNoteOpen);
    elements.backToNotes.addEventListener("click", () => {
      if (state.isSavingNote || elements.noteSaveDialog.open) return;
      elements.noteSaveError.hidden = true;
      elements.noteSaveDialog.showModal();
    });
    elements.noteSaveYes.addEventListener("click", () => handleSaveNote({ returnToList: true }));
    elements.noteSaveNo.addEventListener("click", () => {
      if (state.isSavingNote) return;
      elements.noteSaveDialog.close();
      navigate("notes");
    });
    elements.noteSaveCancel.addEventListener("click", () => elements.noteSaveDialog.close());
    elements.noteSaveDialog.addEventListener("cancel", (event) => {
      if (state.isSavingNote) event.preventDefault();
    });
    elements.noteDisplayMode.addEventListener("change", () => {
      state.noteDisplayMode = elements.noteDisplayMode.value === "title" ? "title" : "preview";
      try {
        localStorage.setItem("today-memo-todo-note-display-mode", state.noteDisplayMode);
      } catch (error) {
        showMessage("表示を切り替えました。この端末では表示設定を保存できませんでした。", true);
      }
      renderNotes();
    });
    elements.noteResizeHandle.addEventListener("pointerdown", startNoteResize);
    elements.noteResizeHandle.addEventListener("pointermove", resizeNoteEditor);
    elements.noteResizeHandle.addEventListener("pointerup", finishNoteResize);
    elements.noteResizeHandle.addEventListener("pointercancel", finishNoteResize);
    elements.saveNoteButton.addEventListener("click", handleSaveNote);
    elements.deleteNoteButton.addEventListener("click", handleDeleteNote);
    elements.newRoutineButton.addEventListener("click", () => navigate("routine-new"));
    elements.addAllDueTodos.addEventListener("click", addAllDueRoutinesToTodo);
    elements.routineDisplayMode.addEventListener("change", () => {
      state.routineDisplayMode = elements.routineDisplayMode.value === "title" ? "title" : "detail";
      try {
        localStorage.setItem("today-memo-todo-routine-display-mode", state.routineDisplayMode);
      } catch (error) {
        showMessage("表示を切り替えました。この端末では表示設定を保存できませんでした。", true);
      }
      renderRoutines();
    });
    elements.routineFilter.addEventListener("change", () => {
      state.routineFilter = elements.routineFilter.value;
      renderRoutines();
    });
    elements.routineCategoryFilter.addEventListener("change", () => {
      state.routineCategoryFilter = elements.routineCategoryFilter.value;
      renderRoutines();
    });
    elements.routineList.addEventListener("click", handleRoutineListAction);
    elements.dueRoutineList.addEventListener("click", handleRoutineListAction);
    elements.homeRoutines.addEventListener("click", handleRoutineListAction);
    elements.backToRoutines.addEventListener("click", () => navigate("routines"));
    elements.routineRepeatType.addEventListener("change", () => {
      if (elements.routineRepeatType.value !== 'weekly') {
        elements.routineWeekdayList.querySelectorAll('input').forEach(input => input.checked = false);
      }
      syncRoutineRepeatFields();
    });
    elements.routineWeekdayList.addEventListener('change', () => {
      elements.routineRepeatType.value = 'weekly';
      syncRoutineRepeatFields();
    });
    document.getElementById('routine-weekdays-preset').addEventListener('click', () => {
      elements.routineRepeatType.value = 'weekly';
      elements.routineWeekdayList.querySelectorAll('input').forEach(input => {
        input.checked = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(input.value);
      });
      syncRoutineRepeatFields();
      stashRoutineInputs();
    });
    elements.routineForm.addEventListener("submit", handleSaveRoutine);
    elements.routineCancelButton.addEventListener("click", async () => {
      if (confirm("今回の基本設定とサブToDoへの入力を破棄して一覧へ戻りますか？登録済みの内容は残ります。")) {
        await clearRoutineInputs(state.editingRoutineId);
        navigate("routines");
      }
    });
    elements.routineToggleActiveButton.addEventListener("click", toggleEditingRoutineActive);
    elements.routineDeleteButton.addEventListener("click", deleteEditingRoutine);
    elements.exportButton.addEventListener("click", exportBackup);
    elements.importButton.addEventListener("click", () => elements.importFile.click());
    elements.importFile.addEventListener("change", importBackup);

    renderWeekdayInputs();
  }

  function handleRoute() {
    const route = location.hash.replace("#", "") || "home";
    if (route.startsWith('routine-review-')) {
      state.editingRoutineId = decodeURIComponent(route.replace('routine-review-', ''));
      showView('routine-review');
      loadRoutineReview();
      return;
    }

    if (/^home-status-(todo|doing|done)$/.test(route)) {
      showView('home-status');
      renderHomeStatus(route.replace('home-status-', ''));
      return;
    }

    if (route === "note-new") {
      state.editingNoteId = null;
      state.editingNote = null;
      showView("editor");
      loadEditor();
      return;
    }

    if (route.startsWith("note-")) {
      state.editingNoteId = route.replace("note-", "");
      showView("editor");
      loadEditor();
      return;
    }

    if (route.startsWith("todo-detail-")) {
      state.selectedTodoId = decodeURIComponent(route.replace("todo-detail-", ""));
      state.isEditingTodo = false;
      showView("todo-detail");
      loadTodoDetail();
      return;
    }

    if (route === "routine-new") {
      state.editingRoutineId = null;
      state.editingRoutine = null;
      showView("routine-editor");
      loadRoutineEditor();
      return;
    }

    if (route.startsWith("routine-")) {
      state.editingRoutineId = decodeURIComponent(route.replace("routine-", ""));
      showView("routine-editor");
      loadRoutineEditor();
      return;
    }

    showView(["home", "todo", "calendar", "notes", "routines", "settings"].includes(route) ? route : "home");
  }

  function showView(viewName) {
    if (state.todoMode === "completed" && viewName !== "todo" && viewName !== "todo-detail") {
      state.todoMode = "dated";
      resetCompletedList();
    }
    if (viewName !== "todo") {
      clearTodoSelection();
    }

    state.currentView = viewName;

    elements.views.forEach((view) => {
      view.classList.toggle("is-active", view.id === `view-${viewName}`);
    });

    const activeNav = viewName === "home-status" ? "home" : viewName === "todo-detail" ? "todo" : viewName === "editor" ? "notes" : ["routine-editor", "routine-review"].includes(viewName) ? "routines" : viewName;

    document.querySelectorAll(".nav-button").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.go === activeNav);
    });

    if (viewName === "home") renderHome();
    if (viewName === "todo") renderTodo();
    if (viewName === "calendar") renderCalendar();
    if (viewName === "notes") renderNotes();
    if (viewName === "routines") renderRoutines();
  }

  function navigate(viewName) {
    const hash = `#${viewName}`;

    if (location.hash === hash) {
      handleRoute();
      return;
    }

    location.hash = hash;
  }

  function setSelectedDate(date) {
    const nextDate = date || getTodayString();

    if (state.selectedDate && state.selectedDate !== nextDate) {
      clearTodoSelection();
    }

    state.selectedDate = nextDate;

    if (elements.todoDate) {
      elements.todoDate.value = nextDate;
    }

    if (elements.todoAddDateInput) {
      elements.todoAddDateInput.value = nextDate;
    }
  }

  function setTodoMode(mode) {
    const nextMode = ["undated", "completed"].includes(mode) ? mode : "dated";

    if (state.todoMode !== nextMode) {
      clearTodoSelection();
      state.todoMode = nextMode;
      resetCompletedList();
    }

    renderTodo();
  }

  function syncTodoModeControls() {
    const mode = state.todoMode;
    elements.todoTitle.textContent = { dated: "日付ごとのやること", undated: "日程未定のやること", completed: "完了済み一覧" }[mode];
    for (const [key, tab] of [["dated", elements.todoModeDated], ["undated", elements.todoModeUndated], ["completed", elements.todoModeCompleted]]) {
      tab.classList.toggle("is-active", key === mode);
      tab.setAttribute("aria-selected", String(key === mode));
    }
    elements.todoDatedControls.hidden = mode !== "dated";
    elements.todoUndatedControls.hidden = mode !== "undated";
    elements.completedControls.hidden = mode !== "completed";
  }

  async function renderHome() {
    try {
      const today = getTodayString();
      const [notes, routines] = await Promise.all([
        window.TMTDB.getAllNotes(),
        window.TMTDB.getAllRoutines()
      ]);
      await syncAutoRoutineTodos(routines);
      const todos = await window.TMTDB.visibleTodos(today);
      const dueRoutines = getDueRoutines(routines, today);

      elements.homeDate.textContent = formatDate(today);
      elements.countTodo.textContent = todos.filter((todo) => todo.status === "todo").length;
      elements.countDoing.textContent = todos.filter((todo) => todo.status === "doing").length;
      elements.countDone.textContent = todos.filter((todo) => todo.status === "done").length;
      elements.countRoutinesDue.textContent = dueRoutines.length;
      renderRoutineCards(elements.homeRoutines, dueRoutines.slice(0, 3), { compact: true });
      renderRecentNotes(notes.slice(0, 4));
    } catch (error) {
      showMessage("ホーム画面の読み込みに失敗しました。", true);
    }
  }

  function renderRecentNotes(notes) {
    elements.recentNotes.innerHTML = "";

    if (!notes.length) {
      elements.recentNotes.append(createEmptyState("まだメモがありません。"));
      return;
    }

    notes.forEach((note) => {
      elements.recentNotes.append(createNoteButton(note));
    });
  }

  function getCompletedDisplay() {
    try {
      return localStorage.getItem("tmt-completed-display") === "title" ? "title" : "detail";
    } catch {
      return "detail";
    }
  }

  function syncCompletedActions() {
    const count = state.completedIds.size;
    elements.completedSelect.textContent = state.completedSelecting ? "キャンセル" : "複数選択";
    elements.completedSelect.setAttribute("aria-pressed", String(state.completedSelecting));
    elements.completedActions.hidden = !state.completedSelecting;
    elements.completedCount.textContent = count + "件選択";
    elements.completedCopy.disabled = elements.completedDelete.disabled = !count || state.completedBusy;
    elements.completedSelect.disabled = state.completedBusy;
    elements.completedTitle.setAttribute("aria-pressed", String(state.completedDisplay === "title"));
    elements.completedDetail.setAttribute("aria-pressed", String(state.completedDisplay !== "title"));
  }

  function bindCompletedControls() {
    for (const [button, mode] of [[elements.completedTitle, "title"], [elements.completedDetail, "detail"]]) {
      button.addEventListener("click", () => {
        state.completedDisplay = mode;
        try { localStorage.setItem("tmt-completed-display", mode); } catch { /* Session only. */ }
        syncCompletedActions();
        filterCompletedTodos();
      });
    }
    elements.completedSelect.addEventListener("click", () => {
      state.completedSelecting = !state.completedSelecting;
      state.completedIds.clear();
      syncCompletedActions();
      filterCompletedTodos();
    });
    elements.completedCopy.addEventListener("click", () => actOnCompleted("copy"));
    elements.completedDelete.addEventListener("click", () => actOnCompleted("delete"));
    syncCompletedActions();
  }

  function selectedCompletedGroups() {
    return (state.completedGroups || []).filter(group => state.completedIds.has(group[0].id));
  }

  async function actOnCompleted(action) {
    if (!state.completedSelecting || state.completedBusy || state.isCopyingTodos) return;
    const groups = selectedCompletedGroups();
    if (!groups.length) return;
    state.completedBusy = true;
    syncCompletedActions();
    try {
      if (action === "copy") {
        await copyCompletedTodo(groups[0], groups);
        return;
      }
      if (action !== "delete") return;
      const targets = await confirmCompletedDeletion(groups);
      if (!targets?.length) return;
      await window.TMTDB.deleteCompletedTodos(targets);
      if (state.todoMode === "completed") {
        state.completedSelecting = false;
        state.completedIds.clear();
        await renderTodo();
      }
      showMessage("完了済みのToDoを" + targets.length + "件削除しました。");
      renderHome();
    } catch (error) {
      if (error.message === "completed-conflict") {
        await renderTodo();
        showMessage("選択したToDoに変更があったため、削除しませんでした。内容をご確認ください。", true);
      } else {
        showMessage("削除できませんでした。もう一度お試しください。", true);
      }
    } finally {
      state.completedBusy = false;
      syncCompletedActions();
    }
  }

  // Keep a snapshot of each group. Never expand a selection by title at write time.
  function buildCompletedReview(container, groups, deleting) {
    const choices = groups.map(group => {
      const row = document.createElement("label");
      const title = document.createElement("strong");
      title.textContent = group[0].title;
      row.append(title);
      if (group.length === 1) {
        const date = document.createElement("span");
        date.textContent = completedSourceText(group[0]);
        row.append(date);
        container.append(row);
        return () => group;
      }
      const select = document.createElement("select");
      select.className = "select";
      select.setAttribute("aria-label", group[0].title + (deleting ? "の削除対象" : "のコピー元"));
      group.forEach((todo, i) => select.add(new Option(completedSourceText(todo), String(i))));
      if (deleting) select.add(new Option("このタイトルの完了分すべて（" + group.length + "件）", "all"));
      row.append(select);
      container.append(row);
      return () => deleting && select.value === "all" ? group : [group[select.selectedIndex]];
    });
    return () => choices.flatMap(read => read());
  }

  function confirmCompletedDeletion(groups) {
    const dialog = document.createElement("dialog");
    dialog.className = "todo-copy-dialog completed-deletion";
    dialog.setAttribute("aria-labelledby", "completed-delete-heading");
    dialog.innerHTML = `
      <form method="dialog" class="dialog-card">
        <h2 id="completed-delete-heading">完了済みのToDoを削除</h2>
        <p class="muted">同じタイトルは予定日の新しい1件を選んでいます。削除する予定を確認してください。</p>
        <div class="completed-review"></div>
        <p class="completed-warning" role="status"></p>
        <div class="todo-copy-dialog-actions">
          <button class="secondary-button" type="submit" value="cancel" autofocus>キャンセル</button>
          <button class="danger-button" type="submit" value="delete"></button>
        </div>
      </form>`;
    const review = dialog.querySelector(".completed-review");
    dialog.querySelector(".muted").hidden = !groups.some(group => group.length > 1);
    const read = buildCompletedReview(review, groups, true);
    const update = () => {
      const items = read();
      const children = items.reduce((n, todo) => n + (todo.subtasks?.length || 0), 0);
      const description = ["元のToDo " + items.length + "件"];
      if (items.some(item => item.details?.trim())) description.push("詳細メモ");
      if (children) description.push("サブToDo " + children + "件");
      dialog.querySelector(".completed-warning").textContent =
        description.join("、") + "を削除します。元に戻せません。";
      dialog.querySelector(".danger-button").textContent = items.length + "件を削除";
    };
    review.addEventListener("change", update);
    update();
    document.body.append(dialog);
    return new Promise(resolve => {
      const cancel = () => dialog.close("cancel");
      window.addEventListener("hashchange", cancel);
      dialog.addEventListener("close", () => {
        const result = dialog.returnValue === "delete" ? read() : null;
        window.removeEventListener("hashchange", cancel);
        dialog.remove();
        resolve(result);
      }, { once: true });
      dialog.showModal();
    });
  }

  function resetCompletedList() {
    state.completedSelecting = false;
    state.completedIds.clear();
    syncCompletedActions();
    state.completedScroll = null;
    state.completedGroups = null;
    elements.completedSearch.value = "";
  }

  // Group for display only. A memo edit is not a new completion.
  function groupCompletedTodos(todos) {
    const groups = new Map();
    const done = todos.filter(todo => todo.status === "done").sort((a, b) =>
      (b.date || "").localeCompare(a.date || "") ||
      (b.time || "").localeCompare(a.time || "") ||
      (b.createdAt || "").localeCompare(a.createdAt || ""));
    for (const todo of done) {
      const title = todo.title.trim();
      if (!groups.has(title)) groups.set(title, []);
      groups.get(title).push(todo);
    }
    return [...groups.values()];
  }

  function completedSourceText(todo) {
    const parts = [todo.date ? [todo.date.replaceAll("-", "/"), todo.time].filter(Boolean).join(" ") : "日程未定"];
    if (todo.subtasks?.length) parts.push("サブ" + todo.subtasks.length + "件");
    if (todo.details?.trim()) parts.push("メモあり");
    return parts.join(" ・ ");
  }

  function createCompletedItem(group) {
    const todo = group[0];
    const selecting = state.completedSelecting;
    const row = document.createElement(selecting ? "label" : "div");
    row.className = "completed-row";
    if (state.completedDisplay === "title") row.classList.add("title-only");
    const open = document.createElement(selecting ? "span" : "button");
    open.className = "completed-open";
    if (!selecting) {
      open.type = "button";
      open.dataset.todoId = todo.id;
    }
    const title = document.createElement("strong");
    title.textContent = todo.title;
    open.append(title);
    if (state.completedDisplay !== "title") {
      const meta = document.createElement("span");
      meta.textContent = completedSourceText(todo) + (group.length > 1 ? " ・ 完了" + group.length + "回" : "");
      open.append(meta);
    }
    if (selecting) {
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = state.completedIds.has(todo.id);
      check.setAttribute("aria-label", todo.title + "を選択");
      check.addEventListener("change", () => {
        if (check.checked) state.completedIds.add(todo.id);
        else state.completedIds.delete(todo.id);
        syncCompletedActions();
      });
      row.append(check, open);
      return row;
    }
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "completed-copy";
    copy.textContent = "コピー";
    copy.setAttribute("aria-label", todo.title + "をコピー");
    copy.addEventListener("click", () => copyCompletedTodo(group));
    row.append(open, copy);
    return row;
  }

  function renderCompletedTodos() {
    const normalize = text => text.normalize("NFKC").toLowerCase().trim();
    const query = normalize(elements.completedSearch.value);
    const groups = state.completedGroups.filter(group => normalize(group[0].title).includes(query));
    if (elements.completedSort.value === "title") {
      const byName = new Intl.Collator("ja", { numeric: true });
      groups.sort((a, b) => byName.compare(a[0].title, b[0].title));
    }
    const fragment = document.createDocumentFragment();
    const total = state.completedGroups.length;
    elements.completedSummary.textContent = (query ? groups.length + "件 / " : "") +
      "全" + total + "件　同じタイトルは1件にまとめて表示";
    if (!groups.length) fragment.append(createEmptyState(total ? "一致するToDoはありません。" : "完了済みのToDoはまだありません。"));
    for (const group of groups) fragment.append(createCompletedItem(group));
    elements.todoList.replaceChildren(fragment);
    if (state.currentView === "todo" && state.completedScroll !== null) {
      window.scrollTo({ top: state.completedScroll, behavior: "instant" });
      state.completedScroll = null;
    }
  }

  function filterCompletedTodos() {
    if (state.todoMode === "completed" && state.completedGroups) renderCompletedTodos();
  }


  let todoRequest = 0;
  async function renderTodo() {
    const request = ++todoRequest;
    try {
      const isUndated = state.todoMode === "undated";
      syncTodoModeControls();
      if (state.todoMode === "completed") {
        clearTodoSelection();
        state.completedGroups = null;
        elements.completedSummary.textContent = "読み込み中…";
        elements.todoList.replaceChildren();
        const todos = await window.TMTDB.getAllTodos();
        if (request === todoRequest && state.todoMode === "completed") {
          state.completedGroups = groupCompletedTodos(todos);
          state.completedIds = new Set(selectedCompletedGroups().map(group => group[0].id));
          if (!state.completedGroups.length) state.completedSelecting = false;
          syncCompletedActions();
          renderCompletedTodos();
        }
        return;
      }
      if (elements.todoList.querySelector(".completed-row")) elements.todoList.replaceChildren();
      const date = state.selectedDate;
      const selecting = state.isTodoSelectMode;
      const todos = isUndated ? await window.TMTDB.getUndatedTodos() : await window.TMTDB.visibleTodos(date);
      if (request !== todoRequest || date !== state.selectedDate || isUndated !== (state.todoMode === "undated") ||
          selecting !== state.isTodoSelectMode) return;
      const orderedTodos = isUndated ? todos : todos.sort(compareTodosByTime);
      elements.todoList.innerHTML = "";
      if (isUndated) {
        clearTodoSelection();
      } else {
        syncSelectedTodoIds(orderedTodos);
        renderTodoBulkControls(orderedTodos);
      }

      if (!orderedTodos.length) {
        elements.todoList.append(createEmptyState(isUndated ? "日程未定のやることはまだありません。" : "この日のToDoはまだありません。"));
        return;
      }

      orderedTodos.forEach((todo) => elements.todoList.append(createTodoItem(todo, true)));
    } catch (error) {
      if (request !== todoRequest) return;
      elements.completedSummary.textContent = "";
      showMessage("ToDoの読み込みに失敗しました。", true);
    }
  }

  async function renderCalendar() {
    const year = state.calendarYear;
    const month = state.calendarMonth;
    const startDate = buildDateString(year, month, 1);
    const endDate = buildDateString(year, month, getDaysInMonth(year, month));

    try {
      const [todos, routines] = await Promise.all([
        window.TMTDB.getAllTodos(),
        window.TMTDB.getAllRoutines()
      ]);
      const todoCounts = countTodosByDate(todos, startDate, endDate);
      const routineCounts = countRoutinesByDate(routines, startDate, endDate);
      const today = getTodayString();
      const selectedDate = state.selectedDate;
      const firstWeekday = new Date(year, month - 1, 1).getDay();
      const daysInMonth = getDaysInMonth(year, month);

      elements.calendarMonthLabel.textContent = `${year}年${month}月`;
      elements.calendarGrid.innerHTML = "";

      for (let i = 0; i < firstWeekday; i += 1) {
        const empty = document.createElement("div");
        empty.className = "calendar-day is-empty";
        elements.calendarGrid.append(empty);
      }

      for (let day = 1; day <= daysInMonth; day += 1) {
        const date = buildDateString(year, month, day);
        const todoCount = todoCounts.get(date) || 0;
        const routineCount = routineCounts.get(date) || 0;
        elements.calendarGrid.append(createCalendarDay(date, day, todoCount, routineCount, date === today, date === selectedDate));
      }
    } catch (error) {
      showMessage("カレンダーの読み込みに失敗しました。", true);
    }
  }

  function createCalendarDay(date, day, todoCount, routineCount, isToday, isSelected) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day";
    button.dataset.calendarDate = date;
    button.setAttribute("aria-label", `${date} ToDo ${todoCount}件 ルーチン ${routineCount}件`);

    if (todoCount > 0) button.classList.add("has-todos");
    if (routineCount > 0) button.classList.add("has-routines");
    if (isToday) button.classList.add("is-today");
    if (isSelected) button.classList.add("is-selected");

    const dayNumber = document.createElement("span");
    dayNumber.className = "calendar-day-number";
    dayNumber.textContent = day;
    button.append(dayNumber);

    if (todoCount > 0) {
      const countLabel = document.createElement("span");
      countLabel.className = "calendar-count";
      countLabel.textContent = `${todoCount}件`;
      button.append(countLabel);
    }

    if (routineCount > 0) {
      const routineLabel = document.createElement("span");
      routineLabel.className = "calendar-routine-count";
      routineLabel.textContent = `R ${routineCount}`;
      button.append(routineLabel);
    }

    return button;
  }

  function handleCalendarDateClick(event) {
    const day = event.target.closest("[data-calendar-date]");

    if (!day) {
      return;
    }

    state.todoMode = "dated";
    setSelectedDate(day.dataset.calendarDate);
    navigate("todo");
  }

  function moveCalendarMonth(amount) {
    const date = new Date(state.calendarYear, state.calendarMonth - 1 + amount, 1);
    state.calendarYear = date.getFullYear();
    state.calendarMonth = date.getMonth() + 1;
    renderCalendar();
  }

  function showCurrentCalendarMonth() {
    const today = new Date();
    state.calendarYear = today.getFullYear();
    state.calendarMonth = today.getMonth() + 1;
    renderCalendar();
  }

  async function deleteCalendarMonthTodos() {
    const year = state.calendarYear;
    const month = state.calendarMonth;
    const startDate = buildDateString(year, month, 1);
    const endDate = buildDateString(year, month, getDaysInMonth(year, month));
    const monthLabel = `${year}年${month}月`;

    try {
      const todos = await window.TMTDB.getTodosByDateRange(startDate, endDate);

      if (!todos.length) {
        showMessage(`${monthLabel}に削除対象のToDoはありません。`);
        return;
      }

      const ok = confirm(`${monthLabel}のToDoをすべて削除します。\n\n通常ToDo、ルーチン由来ToDoと、その中のサブToDoもすべて削除されます。\nこの操作は元に戻せません。\n\n削除してよろしいですか？`);

      if (!ok) {
        return;
      }

      await rememberRoutineTodoDeletionsForDateRange(startDate, endDate);
      await Promise.all(todos.map((todo) => deleteTodoWithRoutineMemory(todo)));
      showMessage(`${monthLabel}のToDoを${todos.length}件削除しました。`);
      renderCalendar();
      renderTodo();
      renderHome();
    } catch (error) {
      showMessage("表示月のToDo削除に失敗しました。", true);
    }
  }

  function countTodosByDate(todos, first, last) {
    const now = getTodayString();
    const counts = new Map();
    const add = date => counts.set(date, (counts.get(date) || 0) + 1);
    for (const todo of todos) {
      if (todo.date >= first && todo.date <= last) add(todo.date);
      if (todo.status === "done") continue;
      const plans = window.TMTDB.normalizeSubtasks(todo.subtasks).filter(item => item.days > 1);
      if (!plans.length) continue;
      for (let date = first; date <= last; date = addDays(date, 1)) {
        if (date !== todo.date && plans.some(item => TMTDays.appears(todo, item, date, now))) add(date);
      }
    }
    return counts;
  }

  function countRoutinesByDate(routines, startDate, endDate) {
    return routines.reduce((counts, routine) => {
      if (!routine.isActive || !routine.nextDueDate || routine.nextDueDate < startDate || routine.nextDueDate > endDate) {
        return counts;
      }

      counts.set(routine.nextDueDate, (counts.get(routine.nextDueDate) || 0) + 1);
      return counts;
    }, new Map());
  }

  function bindTodoCreation(form, titleInput, dated) {
    const container = document.getElementById(form.id + "-subtasks");
    const actions = container.parentElement;
    let readDraft = window.TMTSubtasks.createDraft(container);
    let saving = false;
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (saving) return;
      const title = titleInput.value.trim();
      const date = dated ? elements.todoAddDateInput.value || state.selectedDate : "";
      const time = dated ? elements.todoTimeInput.value || "" : "";
      if (dated && !date) return showMessage("日付を入力してください。", true);
      if (!title) {
        showMessage(dated ? "ToDoの内容を入力してください。" : "やることを入力してください。", true);
        titleInput.focus();
        return;
      }
      saving = form.inert = actions.inert = true;
      try {
        const subtasks = readDraft();
        if (!subtasks) return;
        await window.TMTDB.addTodo(title, date, time, { subtasks });
      } catch (error) {
        showMessage("追加できませんでした。入力内容を残しています。もう一度お試しください。", true);
        return;
      } finally {
        saving = form.inert = actions.inert = false;
      }
      titleInput.value = "";
      readDraft = window.TMTSubtasks.createDraft(container);
      if (dated) {
        elements.todoTimeInput.value = "";
        setSelectedDate(date);
        clearTodoSelection();
        renderHome();
      }
      showMessage(dated ? "ToDoを追加しました。" : "日程未定のやることに追加しました。");
      renderTodo();
    });
  }

  function handleTodoOpen(event) {
    const row = event.target.closest("[data-todo-id]");

    if (!row || !row.dataset.todoId) {
      return;
    }

    const todoId = row.dataset.todoId;

    const statusButton = event.target.closest(".todo-cycle-status");
    if (statusButton) {
      // Pointer gestures are handled on the button. Only keyboard/AT clicks
      // need activation here; a click after a hold must never advance again.
      if (!state.isTodoSelectMode && !event.detail) stepListStatus(row, statusButton, "next");
      return;
    }

    if (state.isTodoSelectMode) {
      event.preventDefault();
      toggleSelectedTodo(todoId);
      renderTodo();
      return;
    }

    if (state.currentView === "home-status") {
      state.todoMode = "dated";
      setSelectedDate(getTodayString());
    }
    if (state.todoMode === "completed") state.completedScroll = window.scrollY;
    navigate(`todo-detail-${encodeURIComponent(todoId)}`);
  }

  async function loadTodoDetail() {
    try {
      const todo = await window.TMTDB.getTodo(state.selectedTodoId);

      if (!todo) {
        showMessage("ToDoが見つかりません。", true);
        navigate("todo");
        return;
      }

      state.selectedTodo = todo;
      document.getElementById('todo-details-input').value = todo.details || '';
      document.getElementById('todo-details-save-status').textContent = '';
      const followUp = state.todoMode === "dated" && state.selectedDate !== todo.date &&
        window.TMTDB.normalizeSubtasks(todo.subtasks).some(item =>
          TMTDays.appears(todo, item, state.selectedDate, getTodayString()));
      if (!followUp && state.todoMode !== "completed") {
        state.todoMode = todo.date ? "dated" : "undated";
        if (todo.date) setSelectedDate(todo.date);
      }
      renderTodoDetail(todo, state.isEditingTodo);
      state.refreshSubtasks = window.TMTSubtasks.editor(document.getElementById('todo-subtasks'), {
        kind: 'todo', owner: todo,
        onSaved: updated => { if (state.selectedTodoId === updated.id) state.selectedTodo = updated; }
      });
      // Open each ToDo at its main controls, regardless of the list's scroll position.
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } catch (error) {
      showMessage("ToDo詳細の読み込みに失敗しました。", true);
    }
  }

  function renderTodoDetail(todo, isEditing = false) {
    state.isEditingTodo = isEditing;
    elements.todoDetailHeading.textContent = isEditing ? "ToDo編集" : "ToDoを確認";
    elements.todoDetailDisplay.hidden = isEditing;
    elements.todoEditPanel.hidden = !isEditing;
    elements.todoDetailRoutine.textContent = todo.routineId ? "元のルーチンを編集" : "ルーチンとして登録";
    elements.todoDetailDelete.disabled = isEditing;

    const todoDate = todo.date || "";
    elements.todoDetailTitle.textContent = todo.title;
    elements.todoDetailDate.textContent = todoDate || "日程未定";
    elements.todoDetailTime.textContent = formatTodoTime(todo.time);
    elements.todoDetailStatus.textContent = STATUS_LABELS[todo.status] || STATUS_LABELS.todo;
    elements.todoDetailStatus.className = `status-badge status-${todo.status}`;
    elements.todoDetailBack.disabled = todo.status === "todo";
    elements.todoDetailNext.disabled = todo.status === "done";
    elements.todoDetailNext.textContent = todo.status === "done" ? "完了済み" : "進める";

    if (isEditing) {
      elements.todoEditDateInput.value = todoDate;
      elements.todoEditTimeInput.value = todo.time || "";
      syncTodoEditTimeState();
      elements.todoEditTitleInput.value = todo.title;
      elements.todoEditTitleInput.focus();
    }
  }

  async function handleSaveTodoDetails(event) {
    event.preventDefault();
    const id = state.selectedTodoId;
    const button = document.getElementById('todo-details-save');
    if (!id || button.disabled) return;
    const details = document.getElementById('todo-details-input').value;
    const status = document.getElementById('todo-details-save-status');
    button.disabled = true;
    status.textContent = '保存中…';
    try {
      await autoSaveTodoEdit();
      const todo = await window.TMTDB.getTodo(id);
      if (!todo) throw new Error('ToDo not found');
      const saved = await window.TMTDB.updateTodo({ ...todo, details });
      if (state.selectedTodoId === id) {
        state.selectedTodo = saved;
        status.textContent = document.getElementById('todo-details-input').value === details
          ? '詳細メモを保存しました' : '未保存の変更があります';
      }
    } catch (error) {
      if (state.selectedTodoId === id) status.textContent = '保存できませんでした。もう一度保存してください。';
    } finally {
      button.disabled = false;
    }
  }

  function confirmParentCompletion(todos) {
    const remaining = todos.flatMap(todo => window.TMTDB.normalizeSubtasks(todo.subtasks))
      .filter(item => item.days > 1 && item.status !== "done");
    if (!remaining.length) return true;
    return confirm("複数日のサブToDoが " + remaining.length +
      " 件残っています。親を完了にすると、開始日以外の一覧には表示されなくなります。完了にしますか？");
  }

  async function handleTodoDetailAction(action) {
    if (!state.selectedTodo || state.isEditingTodo) {
      return;
    }

    try {
      if (action === "delete") {
        if (confirm("このToDoと、中にあるサブToDoをすべて削除しますか？")) {
          await deleteTodoWithRoutineMemory(state.selectedTodo);
          showMessage("ToDoを削除しました。");
          state.selectedTodo = null;
          state.selectedTodoId = null;
          clearTodoSelection();
          navigate("todo");
        }
      } else {
        const nextStatus = getNextStatus(state.selectedTodo.status, action);

        if (nextStatus) {
          state.selectedTodo = await window.TMTDB.changeTodoStatus(state.selectedTodo.id, (status, latest) => {
            const next = getNextStatus(status, action);
            if (!next || (next === "done" && !confirmParentCompletion([latest]))) return status;
            return next;
          });
          renderTodoDetail(state.selectedTodo, false);
        }
      }

      renderHome();
    } catch (error) {
      showMessage("ToDoの更新に失敗しました。", true);
    }
  }

  function startTodoEdit() {
    if (!state.selectedTodo) {
      return;
    }

    renderTodoDetail(state.selectedTodo, true);
  }

  function scheduleTodoEditAutoSave() {
    window.clearTimeout(state.todoEditAutoSaveTimer);
    state.todoEditAutoSaveTimer = window.setTimeout(autoSaveTodoEdit, 500);
  }

  function syncTodoEditTimeState() {
    const hasDate = Boolean(elements.todoEditDateInput.value);
    elements.todoEditTimeInput.disabled = !hasDate;

    if (!hasDate) {
      elements.todoEditTimeInput.value = "";
    }
  }

  async function autoSaveTodoEdit() {
    if (!state.selectedTodo || !state.isEditingTodo) {
      return;
    }

    const title = elements.todoEditTitleInput.value.trim();
    const date = elements.todoEditDateInput.value || "";
    const time = date ? elements.todoEditTimeInput.value || "" : "";

    if (!title) {
      return;
    }

    if (state.selectedTodo.date === date && state.selectedTodo.time === time && state.selectedTodo.title === title) {
      return;
    }

    try {
      state.selectedTodo = await window.TMTDB.updateTodo({ ...state.selectedTodo, date, title, time });
      if (state.todoMode !== "completed") {
        state.todoMode = state.selectedTodo.date ? "dated" : "undated";
        if (state.selectedTodo.date) setSelectedDate(state.selectedTodo.date);
        renderTodo();
      }
      state.refreshSubtasks?.(state.selectedTodo);
      renderHome();
    } catch (error) {
      showMessage("ToDoの自動保存に失敗しました。", true);
    }
  }

  async function finishTodoEdit() {
    if (!state.selectedTodo) {
      return;
    }

    window.clearTimeout(state.todoEditAutoSaveTimer);
    await autoSaveTodoEdit();
    renderTodoDetail(state.selectedTodo, false);
  }

  function paintListStatus(row, button, todo) {
    const label = STATUS_LABELS[todo.status] || STATUS_LABELS.todo;
    const next = STATUS_LABELS[getNextStatus(todo.status, "next")];
    const back = STATUS_LABELS[getNextStatus(todo.status, "back")];
    const hint = [next && "短押しで" + next, back && "0.6秒の長押しで" + back + "に戻す"].filter(Boolean).join("、");
    row.classList.toggle("is-done", todo.status === "done");
    button.className = "todo-cycle-status status-badge status-" + todo.status;
    button.textContent = label;
    button.dataset.status = todo.status;
    button.title = hint;
    button.setAttribute("aria-label", todo.title + "：" + label + "。" + hint);
  }

  async function stepListStatus(row, button, action) {
    if (!getNextStatus(button.dataset.status, action)) return;
    try {
      // Each tap runs in its own read/write transaction, including rapid taps.
      const saved = await window.TMTDB.changeTodoStatus(row.dataset.todoId, (status, latest) => {
        const next = getNextStatus(status, action) || status;
        return next === "done" && !confirmParentCompletion([latest]) ? status : next;
      });
      if (!elements.todoList.contains(row)) return;
      if (row.dataset.followUp && saved.status === "done") {
        renderTodo();
        return;
      }
      paintListStatus(row, button, saved);
      if (state.todoMode === "dated") {
        elements.todoStartAll.disabled = state.isTodoSelectMode ||
          !elements.todoList.querySelector('.todo-row:not([data-follow-up]) .todo-cycle-status[data-status="todo"]');
      }
    } catch (error) {
      showMessage("ToDoの状態を保存できませんでした。もう一度お試しください。", true);
    }
  }

  function createTodoItem(todo, inTodoList = false) {
    const quick = inTodoList && !state.isTodoSelectMode;
    const row = document.createElement(state.isTodoSelectMode ? "label" : quick ? "div" : "button");
    row.className = `todo-row ${state.isTodoSelectMode ? "is-selectable" : ""} ${todo.status === "done" ? "is-done" : ""} ${todo.isPriority === true ? "is-priority" : ""}`;
    row.dataset.todoId = todo.id;

    if (quick) {
      row.classList.add("has-status-button");
    } else if (!state.isTodoSelectMode) {
      row.type = "button";
    }

    if (state.isTodoSelectMode) {
      const checkbox = document.createElement("input");
      checkbox.className = "todo-row-check";
      checkbox.type = "checkbox";
      checkbox.checked = state.selectedTodoIds.has(todo.id);
      checkbox.setAttribute("aria-label", `${todo.title}を選択`);
      row.append(checkbox);
    }

    const time = document.createElement("span");
    time.className = "todo-row-time";
    time.textContent = todo.date ? formatTodoTime(todo.time) : "未定";
    if (todo.date && /^([01]\d|2[0-3]):[0-5]\d$/.test(todo.time || "")) {
      const [hours, minutes] = todo.time.split(":").map(Number);
      const total = hours * 60 + minutes;
      const period = total >= 300 && total < 720 ? "morning"
        : total >= 720 && total <= 1020 ? "afternoon" : "night";
      time.dataset.period = period;
      time.title = period === "morning" ? "午前（05:00〜11:59）"
        : period === "afternoon" ? "午後（12:00〜17:00）" : "夜（17:01〜翌04:59）";
    }

    const title = document.createElement("span");
    title.className = "todo-row-title";
    const titleText = document.createElement("span");
    titleText.className = "todo-row-title-text";
    titleText.textContent = todo.title;
    title.append(titleText);
    if (typeof todo.details === "string" && todo.details.trim()) {
      const memoMarker = document.createElement("span");
      memoMarker.className = "todo-note-marker";
      memoMarker.textContent = "📝 メモ";
      memoMarker.title = "詳細メモあり";
      memoMarker.setAttribute("aria-label", "詳細メモあり");
      title.append(memoMarker);
    }
    const subtasks = window.TMTDB.normalizeSubtasks(todo.subtasks);
    if (subtasks.length) {
      title.classList.add('has-subtasks');
      const progress = document.createElement('span');
      progress.className = 'subtask-progress';
      const date = inTodoList && state.todoMode === "dated" ? state.selectedDate : getTodayString();
      const followUp = (!inTodoList || state.todoMode === "dated") && todo.date !== date;
      if (followUp) row.dataset.followUp = "true";
      progress.textContent = (followUp ? "継続中・" : "") + TMTDays.summary(todo, subtasks, date);
      progress.setAttribute('aria-label', `サブToDo ${progress.textContent}`);
      title.append(progress);
    }

    const badge = document.createElement(quick ? "button" : "span");
    if (quick) {
      badge.type = "button";
      paintListStatus(row, badge, todo);
      window.TMTSubtasks.bindStatusGesture(row, badge, action => {
        if (!state.isTodoSelectMode && elements.todoList.contains(row)) stepListStatus(row, badge, action);
      });
    } else {
      badge.className = `status-badge status-${todo.status}`;
      badge.textContent = STATUS_LABELS[todo.status] || STATUS_LABELS.todo;
    }

    const badges = document.createElement("span");
    badges.className = "todo-row-badges";

    if (todo.isPriority === true) {
      const priorityBadge = document.createElement("span");
      priorityBadge.className = "priority-badge";
      priorityBadge.textContent = "優先";
      badges.append(priorityBadge);
    }

    badges.append(badge);
    if (quick) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "todo-open-detail";
      open.append(time, title);
      row.append(open, badges);
    } else {
      row.append(time, title, badges);
    }
    return row;
  }

  function renderTodoBulkControls(todos) {
    const todoCount = todos.length;
    const todoStatusCount = todos.filter(todo => todo.date === state.selectedDate && todo.status === "todo").length;
    const selectedCount = state.selectedTodoIds.size;
    const copyOnly = todos.some(todo => todo.date !== state.selectedDate && state.selectedTodoIds.has(todo.id));
    elements.todoCopyOnlyHint.hidden = !copyOnly;
    const selectedProgressableCount = todos.filter((todo) => state.selectedTodoIds.has(todo.id) && todo.status !== "done").length;
    const selectedRevertableCount = todos.filter((todo) => state.selectedTodoIds.has(todo.id) && todo.status !== "todo").length;

    elements.todoSelectPanel.hidden = !state.isTodoSelectMode;
    elements.todoSelectMode.disabled = !todoCount || state.isTodoSelectMode;
    elements.todoStartAll.disabled = state.isTodoSelectMode || !todoStatusCount;
    elements.todoCopyDateInput.value = state.isTodoSelectMode ? elements.todoCopyDateInput.value || addDays(state.selectedDate, 1) : "";
    elements.todoSelectAll.disabled = !todoCount || selectedCount === todoCount;
    elements.todoCopySelected.disabled = !selectedCount;
    elements.todoMoveSelected.disabled = copyOnly || !selectedCount;
    elements.todoRevertSelected.disabled = copyOnly || !selectedRevertableCount;
    elements.todoAdvanceSelected.disabled = copyOnly || !selectedProgressableCount;
    elements.todoPrioritizeSelected.disabled = copyOnly || !selectedCount;
    elements.todoUnprioritizeSelected.disabled = copyOnly || !selectedCount;
    const selected = selectedCount === 1 && todos.find(todo => state.selectedTodoIds.has(todo.id));
    elements.todoRoutineSelected.hidden = !selected || copyOnly;
    elements.todoRoutineSelected.textContent = selected?.routineId ? "元のルーチンを編集" : "ルーチンとして登録";
    elements.todoDeleteSelected.disabled = copyOnly || !selectedCount;
    elements.todoSelectedCount.textContent = `選択 ${selectedCount}件`;
  }

  function enterTodoSelectMode() {
    state.isTodoSelectMode = true;
    state.selectedTodoIds.clear();
    renderTodo();
  }

  function toggleSelectedTodo(todoId) {
    if (state.selectedTodoIds.has(todoId)) {
      state.selectedTodoIds.delete(todoId);
      return;
    }

    state.selectedTodoIds.add(todoId);
  }

  function selectAllTodos() {
    elements.todoList.querySelectorAll(".is-selectable[data-todo-id]").forEach(row => {
      state.selectedTodoIds.add(row.dataset.todoId);
    });
    renderTodo();
  }

  // A continuing item links to its original record. Check the latest dates too,
  // in case an action fires while the selection or the view is refreshing.
  async function selectedOriginals(ids) {
    const date = state.selectedDate;
    const todos = await Promise.all(ids.map(id => window.TMTDB.getTodo(id)));
    if (!state.isTodoSelectMode || date !== state.selectedDate || ids.length !== state.selectedTodoIds.size ||
        todos.some(todo => !todo || todo.date !== date || !state.selectedTodoIds.has(todo.id))) {
      showMessage("この日のToDoだけを選択してください。", true);
      return null;
    }
    return todos;
  }

  function clearTodoSelection() {
    state.isTodoSelectMode = false;
    state.selectedTodoIds.clear();
  }

  function syncSelectedTodoIds(todos) {
    const visibleIds = new Set(todos.map((todo) => todo.id));
    state.selectedTodoIds.forEach((id) => {
      if (!visibleIds.has(id)) {
        state.selectedTodoIds.delete(id);
      }
    });
  }

  async function deleteSelectedTodos() {
    const ids = Array.from(state.selectedTodoIds);

    if (!ids.length) {
      showMessage("削除するToDoを選択してください。", true);
      return;
    }

    if (!confirm("選択したToDoと、その中のサブToDoをすべて削除しますか？")) {
      return;
    }

    try {
      const todos = await selectedOriginals(ids);
      if (!todos) return;
      await Promise.all(todos.map(todo => deleteTodoWithRoutineMemory(todo)));
      clearTodoSelection();
      showMessage("選択したToDoを削除しました。");
      renderTodo();
      renderHome();
    } catch (error) {
      showMessage("選択したToDoの削除に失敗しました。", true);
    }
  }

  async function copySelectedTodos() {
    if (state.isCopyingTodos) return;
    elements.message.hidden = true;
    const ids = Array.from(state.selectedTodoIds);
    const targetDate = elements.todoCopyDateInput.value || "";

    if (!ids.length) {
      showCopyResult("コピーするToDoを選択してください。", true);
      return;
    }

    if (!targetDate) {
      showCopyResult("コピー先の日付を指定してください。", true);
      return;
    }

    state.isCopyingTodos = true;
    try {
      const selectedTodos = await Promise.all(ids.map((id) => window.TMTDB.getTodo(id)));
      const targets = selectedTodos.filter(Boolean);
      if (targets.length !== ids.length) {
        showCopyResult("選択したToDoの一部が見つかりません。もう一度選択してください。", true);
        return;
      }
      const options = await confirmTodoCopy(targets, targetDate);
      if (options) await copyTodosToDate(targets, targetDate, options);
    } catch (error) {
      console.error("ToDo copy failed", error);
      showCopyResult("ToDoのコピーに失敗しました。", true);
    } finally {
      state.isCopyingTodos = false;
    }
  }

  function showCopyResult(text, isError = false) {
    showMessage(text, isError);
    // The copy controls are well below the sticky header on phone screens.
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function copyTodosToDate(targets, targetDate, options) {
    if (!targetDate) {
      showCopyResult("コピー先の日付を指定してください。", true);
      return;
    }
    let result = await window.TMTDB.copyTodos(targets, targetDate, options);
    const conflicts = result.conflicts;
    if (conflicts.length) {
      const choice = await confirmCopyConflicts(targets, targetDate, conflicts);
      if (choice !== "all" && choice !== "skip" && choice !== "view") return;
      if (choice !== "view") {
        result = await window.TMTDB.copyTodos(targets, targetDate, options, {
          ids: conflicts, includeDuplicates: choice === "all"
        });
      }
    }
    if (result.changed) {
      showCopyResult("コピー元またはコピー先が変更されました。内容を確認してもう一度お試しください。", true);
      await renderTodo();
      return;
    }
    clearTodoSelection();
    if (state.todoMode === "completed") {
      state.todoMode = "dated";
      resetCompletedList();
    }
    setSelectedDate(targetDate);
    const skipped = targets.length - result.copied;
    const message = result.copied
      ? `${targetDate} に ${result.copied}件コピーしました。` + (skipped ? ` ${skipped}件は重複のためスキップしました。` : "")
      : "コピー先に同じToDoがあるため、追加せずにコピー先を表示しました。";
    showCopyResult(message);
    await renderTodo();
    if (result.copied) renderHome();
  }

  function confirmCopyConflicts(targets, date, ids) {
    const duplicates = new Set(ids);
    const otherCount = targets.length - ids.length;
    const dialog = document.createElement("dialog");
    dialog.className = "todo-copy-dialog";
    dialog.id = "todo-copy-conflicts";
    dialog.setAttribute("aria-labelledby", "copy-conflicts-heading");
    dialog.innerHTML = `
      <form method="dialog" class="dialog-card">
        <h2 id="copy-conflicts-heading">同じ名前・時刻のToDoがあります</h2>
        <p class="conflict-summary"></p>
        <ul></ul>
        <p class="muted">別のToDoとして追加しても、すでにあるToDoやサブToDoの記録はそのまま残ります。</p>
        <div class="todo-copy-dialog-actions">
          <button class="primary-button" type="submit" value="skip" autofocus></button>
          <button class="secondary-button" type="submit" value="all"></button>
          <button class="secondary-button" type="submit" value="cancel">キャンセル</button>
        </div>
      </form>`;
    dialog.querySelector(".conflict-summary").textContent = otherCount
      ? date + " へのコピーで、コピー先または選択した項目の中で" + ids.length + "件が重複します。"
      : date + " に次のToDoがすでにあります。";
    const list = dialog.querySelector("ul");
    for (const todo of targets) {
      if (!duplicates.has(todo.id)) continue;
      const item = document.createElement("li");
      item.textContent = (todo.time || "時刻なし") + "　" + todo.title;
      list.append(item);
    }
    const skip = dialog.querySelector('[value="skip"]');
    if (otherCount) skip.textContent = "重複を除いて" + otherCount + "件コピー";
    else {
      skip.value = "view";
      skip.textContent = "追加せずにコピー先を見る";
    }
    dialog.querySelector('[value="all"]').textContent = otherCount
      ? "重複分も含めて" + targets.length + "件コピー"
      : "別のToDoとして追加";
    return openCopyDialog(dialog);
  }

  function openCopyDialog(dialog) {
    document.body.append(dialog);
    return new Promise(resolve => {
      const cancel = () => dialog.close("cancel");
      window.addEventListener("hashchange", cancel);
      dialog.addEventListener("close", () => {
        window.removeEventListener("hashchange", cancel);
        dialog.remove();
        resolve(dialog.returnValue);
      }, { once: true });
      dialog.showModal();
    });
  }

  async function copyCompletedTodo(group, groups = [group]) {
    if (state.isCopyingTodos) return;
    elements.message.hidden = true;
    state.isCopyingTodos = true;
    try {
      const options = await confirmTodoCopy(group, null, groups);
      if (!options) return;
      const sources = await Promise.all(options.sources.map(item => window.TMTDB.getTodo(item.id)));
      if (sources.some((item, i) => !item || item.status !== "done" || item.updatedAt !== options.sources[i].updatedAt)) {
        showCopyResult("コピー元が変更されました。もう一度お選びください。", true);
        await renderTodo();
        return;
      }
      await copyTodosToDate(sources, options.targetDate, options);
    } catch (error) {
      showCopyResult("ToDoのコピーに失敗しました。", true);
    } finally {
      state.isCopyingTodos = false;
    }
  }

  // A dated bulk selection already has a destination. History needs one
  // source occurrence and a destination in the same confirmation dialog.
  async function confirmTodoCopy(todos, targetDate, groups) {
    const fromHistory = !targetDate;
    const childCount = todos.reduce((sum, todo) => sum + (todo.subtasks?.length || 0), 0);
    if (!fromHistory && !childCount) return { includeSubtasks: false };
    const dialog = document.createElement("dialog");
    dialog.id = "todo-copy-dialog";
    dialog.className = "todo-copy-dialog";
    dialog.setAttribute("aria-labelledby", "todo-copy-heading");
    dialog.innerHTML = `
      <form method="dialog" class="dialog-card">
        <h2 id="todo-copy-heading">ToDoをコピー</h2>
        <p id="todo-copy-summary"></p>
        <div id="todo-copy-history" hidden>
          <div id="todo-copy-single">
            <label class="field-label" for="todo-copy-source">コピー元の予定</label>
            <select id="todo-copy-source" class="select"></select>
          </div>
          <div class="completed-review" hidden></div>
          <label class="field-label" for="todo-copy-destination">コピー先日付</label>
          <input id="todo-copy-destination" class="input" type="date">
        </div>
        <div id="todo-copy-children">
          <label class="todo-copy-option">
            <input id="todo-copy-subtasks" type="checkbox">
            <span>サブToDoもコピーする（任意）</span>
          </label>
          <label class="todo-copy-option">
            <input id="todo-copy-subtask-done" type="checkbox" disabled>
            <span>サブToDoの状態と日別の記録も引き継ぐ</span>
          </label>
        </div>
        <p class="muted">元のToDoはそのまま残り、コピー先は未着手になります。時刻と詳細メモも引き継ぎます。</p>
        <div class="todo-copy-dialog-actions">
          <button class="primary-button" type="submit" value="copy">コピーする</button>
          <button class="secondary-button" type="submit" value="cancel" formnovalidate autofocus>キャンセル</button>
        </div>
      </form>`;
    const summary = dialog.querySelector("#todo-copy-summary");
    const source = dialog.querySelector("#todo-copy-source");
    const destination = dialog.querySelector("#todo-copy-destination");
    const includeSubtasks = dialog.querySelector("#todo-copy-subtasks");
    const preserveDone = dialog.querySelector("#todo-copy-subtask-done");
    let readSources;
    if (fromHistory) {
      const multiple = groups.length > 1;
      summary.textContent = multiple ? groups.length + "件を同じ日にコピー" : todos[0].title;
      dialog.querySelector("#todo-copy-history").hidden = false;
      const review = dialog.querySelector(".completed-review");
      if (multiple) {
        dialog.querySelector("#todo-copy-single").hidden = true;
        review.hidden = false;
        readSources = buildCompletedReview(review, groups, false);
      } else {
        for (const todo of todos) source.add(new Option(completedSourceText(todo), todo.id));
        readSources = () => [todos[source.selectedIndex]];
      }
      destination.required = true;
      destination.value = groups.some(group => group[0].date === state.selectedDate) ? addDays(state.selectedDate, 1) : state.selectedDate;
      const syncSource = () => {
        dialog.querySelector("#todo-copy-children").hidden = !readSources().some(item => item.subtasks?.length);
        includeSubtasks.checked = preserveDone.checked = false;
        preserveDone.disabled = true;
      };
      (multiple ? review : source).addEventListener("change", syncSource);
      syncSource();
    } else {
      summary.textContent = `${targetDate} に親ToDo ${todos.length}件をコピーします（サブToDo計${childCount}件）。`;
    }
    includeSubtasks.addEventListener("change", () => {
      preserveDone.disabled = !includeSubtasks.checked;
      if (!includeSubtasks.checked) preserveDone.checked = false;
    });
    if (await openCopyDialog(dialog) !== "copy") return null;
    return {
      targetDate: targetDate || destination.value,
      sources: fromHistory ? readSources() : todos,
      includeSubtasks: includeSubtasks.checked,
      preserveSubtaskDone: includeSubtasks.checked && preserveDone.checked
    };
  }

  // 選択したToDoの予定日だけを変更し、他の情報を保ったまま移動する。
  async function moveSelectedTodosToDate() {
    const ids = Array.from(state.selectedTodoIds);
    const targetDate = elements.todoCopyDateInput.value || "";

    if (!ids.length) {
      showMessage("移動するToDoを選択してください。", true);
      return;
    }

    if (!targetDate) {
      showMessage("移動先の日付を指定してください。", true);
      return;
    }

    try {
      const targets = await selectedOriginals(ids);
      if (!targets) return;

      await Promise.all(targets.map((todo) => window.TMTDB.updateTodo({ ...todo, date: targetDate })));
      clearTodoSelection();
      setSelectedDate(targetDate);
      showMessage(`${targetDate} に ${targets.length}件移動しました。`);
      renderTodo();
      renderHome();
    } catch (error) {
      console.error("ToDo move failed", error);
      showMessage("ToDoの移動に失敗しました。", true);
    }
  }

  async function advanceSelectedTodos() {
    await moveSelectedTodos("next");
  }

  async function revertSelectedTodos() {
    await moveSelectedTodos("back");
  }

  async function moveSelectedTodos(action) {
    const ids = Array.from(state.selectedTodoIds);
    const isAdvancing = action === "next";

    if (!ids.length) {
      showMessage(`${isAdvancing ? "進める" : "戻す"}ToDoを選択してください。`, true);
      return;
    }

    try {
      const todos = await selectedOriginals(ids);
      if (!todos) return;
      const targets = todos.map((todo) => ({ todo, nextStatus: getNextStatus(todo.status, action) })).filter(({ nextStatus }) => Boolean(nextStatus));

      if (!targets.length) {
        showMessage(`${isAdvancing ? "進められる" : "戻せる"}ToDoはありません。`, true);
        return;
      }

      if (!confirmParentCompletion(targets.filter(t => t.nextStatus === "done").map(t => t.todo))) return;
      await Promise.all(targets.map(({ todo, nextStatus }) => window.TMTDB.updateTodo({ ...todo, status: nextStatus })));
      const todoCount = targets.filter(({ nextStatus }) => nextStatus === "todo").length;
      const doingCount = targets.filter(({ nextStatus }) => nextStatus === "doing").length;
      const doneCount = targets.filter(({ nextStatus }) => nextStatus === "done").length;
      const message = [
        todoCount ? `${todoCount}件を未着手にしました。` : "",
        doingCount ? `${doingCount}件を対応中にしました。` : "",
        doneCount ? `${doneCount}件を完了にしました。` : ""
      ].filter(Boolean).join(" ");

      showMessage(message);
      renderTodo();
      renderHome();
    } catch (error) {
      console.error("Selected ToDo status update failed", error);
      showMessage("選択したToDoの更新に失敗しました。", true);
    }
  }

  async function setSelectedTodosPriority(isPriority) {
    const ids = Array.from(state.selectedTodoIds);

    if (!ids.length) {
      showMessage("優先状態を変更するToDoを選択してください。", true);
      return;
    }

    try {
      const todos = await selectedOriginals(ids);
      if (!todos) return;
      const targets = todos.filter((todo) => todo.isPriority === true !== isPriority);

      if (!targets.length) {
        showMessage(isPriority ? "選択したToDoはすでに優先になっています。" : "選択したToDoの優先はすでに解除されています。");
        return;
      }

      await Promise.all(targets.map((todo) => window.TMTDB.updateTodo({ ...todo, isPriority })));
      showMessage(`${targets.length}件を${isPriority ? "優先にしました" : "優先から解除しました"}。`);
      renderTodo();
      renderHome();
    } catch (error) {
      console.error("Selected ToDo priority update failed", error);
      showMessage("選択したToDoの優先状態を変更できませんでした。", true);
    }
  }

  async function deleteTodoWithRoutineMemory(todo) {
    if (!todo) {
      return;
    }

    await rememberRoutineTodoDeletion(todo);
    await window.TMTDB.deleteTodo(todo.id);
  }

  async function rememberRoutineTodoDeletion(todo) {
    if (!todo.routineId || !todo.date) {
      return;
    }

    const routine = await window.TMTDB.getRoutine(todo.routineId);

    if (!routine) {
      return;
    }

    const excludedTodoDates = new Set(Array.isArray(routine.excludedTodoDates) ? routine.excludedTodoDates : []);
    excludedTodoDates.add(todo.date);
    await window.TMTDB.saveRoutine({
      ...routine,
      excludedTodoDates: Array.from(excludedTodoDates).sort()
    });
  }

  async function rememberRoutineTodoDeletionsForDateRange(startDate, endDate) {
    const routines = await window.TMTDB.getAllRoutines();

    for (const routine of routines) {
      if (!routine.isActive || !routine.autoCreateTodo) {
        continue;
      }

      const dates = getRoutineOccurrenceDatesInRange(routine, startDate, endDate);

      if (!dates.length) {
        continue;
      }

      const excludedTodoDates = new Set(Array.isArray(routine.excludedTodoDates) ? routine.excludedTodoDates : []);
      dates.forEach((date) => excludedTodoDates.add(date));
      await window.TMTDB.saveRoutine({
        ...routine,
        excludedTodoDates: Array.from(excludedTodoDates).sort()
      });
    }
  }

  async function startAllTodoItems() {
    if (state.isTodoSelectMode) {
      return;
    }

    try {
      const todos = await window.TMTDB.getTodosByDate(state.selectedDate);
      const targets = todos.filter((todo) => todo.status === "todo");

      if (!targets.length) {
        showMessage("未着手のToDoはありません。");
        return;
      }

      if (!confirm("この日の未着手ToDoをすべて対応中にしますか？")) {
        return;
      }

      await Promise.all(targets.map((todo) => window.TMTDB.updateTodo({ ...todo, status: "doing" })));
      showMessage("未着手のToDoを対応中にしました。");
      renderTodo();
      renderHome();
    } catch (error) {
      showMessage("未着手ToDoの一括更新に失敗しました。", true);
    }
  }

  function compareTodosByTime(a, b) {
    const timeA = a.time || "";
    const timeB = b.time || "";

    if (timeA && timeB) {
      return timeA.localeCompare(timeB) || a.createdAt.localeCompare(b.createdAt);
    }

    if (timeA) return -1;
    if (timeB) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  }

  function formatTodoTime(time) {
    return time || "--:--";
  }

  function getNextStatus(status, action) {
    const index = STATUS_ORDER.indexOf(status);

    if (action === "next" && index < STATUS_ORDER.length - 1) {
      return STATUS_ORDER[index + 1];
    }

    if (action === "back" && index > 0) {
      return STATUS_ORDER[index - 1];
    }

    return null;
  }

  async function renderNotes() {
    try {
      const keyword = elements.noteSearch.value.trim().toLowerCase();
      const notes = await window.TMTDB.getAllNotes();
      const filteredNotes = keyword
        ? notes.filter((note) => `${note.title}\n${note.body}`.toLowerCase().includes(keyword))
        : notes;

      elements.noteList.innerHTML = "";

      if (!filteredNotes.length) {
        elements.noteList.append(createEmptyState(keyword ? "一致するメモはありません。" : "まだメモがありません。"));
        return;
      }

      filteredNotes.forEach((note) => elements.noteList.append(createNoteButton(note, state.noteDisplayMode)));
    } catch (error) {
      showMessage("メモ一覧の読み込みに失敗しました。", true);
    }
  }

  function handleNoteOpen(event) {
    const button = event.target.closest("button[data-note-id]");

    if (button) {
      navigate(`note-${button.dataset.noteId}`);
    }
  }

  async function loadEditor() {
    try {
      applyNoteEditorHeight(getSavedNoteEditorHeight());

      if (!state.editingNoteId) {
        state.editingNote = null;
        elements.noteTitleInput.value = "";
        elements.noteBodyInput.value = "";
        elements.deleteNoteButton.disabled = true;
        return;
      }

      const note = await window.TMTDB.getNote(state.editingNoteId);

      if (!note) {
        showMessage("メモが見つかりません。", true);
        navigate("notes");
        return;
      }

      state.editingNote = note;
      elements.noteTitleInput.value = note.title;
      elements.noteBodyInput.value = note.body;
      elements.deleteNoteButton.disabled = false;
    } catch (error) {
      showMessage("メモの読み込みに失敗しました。", true);
    }
  }

  function startNoteResize(event) {
    const height = elements.noteBodyInput.getBoundingClientRect().height;
    state.noteResize = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height,
      moved: false
    };
    elements.noteResizeHandle.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function resizeNoteEditor(event) {
    if (!state.noteResize || state.noteResize.pointerId !== event.pointerId) {
      return;
    }

    const delta = event.clientY - state.noteResize.startY;
    state.noteResize.moved = state.noteResize.moved || Math.abs(delta) > 4;
    applyNoteEditorHeight(state.noteResize.startHeight + delta);
    event.preventDefault();
  }

  function finishNoteResize(event) {
    if (!state.noteResize || state.noteResize.pointerId !== event.pointerId) {
      return;
    }

    if (!state.noteResize.moved) {
      const currentHeight = elements.noteBodyInput.getBoundingClientRect().height;
      applyNoteEditorHeight(currentHeight < NOTE_EDITOR_EXPANDED_HEIGHT ? NOTE_EDITOR_EXPANDED_HEIGHT : NOTE_EDITOR_MIN_HEIGHT);
    }

    state.noteResize = null;
  }

  function applyNoteEditorHeight(height) {
    const nextHeight = Math.round(Math.min(NOTE_EDITOR_MAX_HEIGHT, Math.max(NOTE_EDITOR_MIN_HEIGHT, height)));
    elements.noteBodyInput.style.height = `${nextHeight}px`;

    try {
      localStorage.setItem("today-memo-todo-note-editor-height", String(nextHeight));
    } catch (error) {
      // The editor remains resizable even when browser storage is unavailable.
    }
  }

  function getSavedNoteEditorHeight() {
    try {
      return Number(localStorage.getItem("today-memo-todo-note-editor-height")) || NOTE_EDITOR_MIN_HEIGHT;
    } catch (error) {
      return NOTE_EDITOR_MIN_HEIGHT;
    }
  }

  function getSavedNoteDisplayMode() {
    try {
      return localStorage.getItem("today-memo-todo-note-display-mode") === "title" ? "title" : "preview";
    } catch (error) {
      return "preview";
    }
  }

  function getSavedRoutineDisplayMode() {
    try {
      return localStorage.getItem("today-memo-todo-routine-display-mode") === "title" ? "title" : "detail";
    } catch (error) {
      return "detail";
    }
  }

  async function renderHomeStatus(status) {
    const list = document.getElementById('home-status-list');
    const today = getTodayString();
    document.getElementById('home-status-title').textContent = `今日の${STATUS_LABELS[status]}`;
    document.getElementById('home-status-date').textContent = formatDate(today);
    list.replaceChildren();
    try {
      const todos = (await window.TMTDB.visibleTodos(today)).filter(todo => todo.status === status).sort(compareTodosByTime);
      // Do not render a stale response after switching between status lists.
      if (location.hash !== `#home-status-${status}`) return;
      if (!todos.length) list.append(createEmptyState(`今日の${STATUS_LABELS[status]}のToDoはありません。`));
      todos.forEach(todo => list.append(createTodoItem(todo)));
    } catch (error) {
      showMessage('今日のToDo一覧を読み込めませんでした。', true);
    }
  }

  async function handleSaveNote(options = {}) {
    if (state.isSavingNote) return;
    state.isSavingNote = true;
    const controls = [elements.saveNoteButton, elements.backToNotes, elements.noteSaveYes, elements.noteSaveNo, elements.noteSaveCancel];
    controls.forEach((button) => { button.disabled = true; });
    elements.noteSaveError.hidden = true;
    const title = elements.noteTitleInput.value.trim() || createTitleFromBody(elements.noteBodyInput.value);
    const body = elements.noteBodyInput.value;

    try {
      const savedNote = await window.TMTDB.saveNote({
        ...state.editingNote,
        title,
        body
      });

      state.editingNote = savedNote;
      state.editingNoteId = savedNote.id;
      elements.deleteNoteButton.disabled = false;
      showMessage("メモを保存しました。");
      if (options.returnToList === true) {
        elements.noteSaveDialog.close();
        navigate("notes");
      } else {
        navigate(`note-${savedNote.id}`);
      }
    } catch (error) {
      showMessage("メモの保存に失敗しました。", true);
      if (elements.noteSaveDialog.open) {
        elements.noteSaveError.textContent = "保存できませんでした。編集内容は残っています。もう一度お試しください。";
        elements.noteSaveError.hidden = false;
      }
    } finally {
      state.isSavingNote = false;
      controls.forEach((button) => { button.disabled = false; });
    }
  }

  async function handleDeleteNote() {
    if (!state.editingNoteId) {
      return;
    }

    if (!confirm("このメモを削除しますか？")) {
      return;
    }

    try {
      await window.TMTDB.deleteNote(state.editingNoteId);
      state.editingNoteId = null;
      state.editingNote = null;
      showMessage("メモを削除しました。");
      navigate("notes");
    } catch (error) {
      showMessage("メモの削除に失敗しました。", true);
    }
  }

  function createNoteButton(note, displayMode = "preview") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-item";
    button.dataset.noteId = note.id;

    const title = document.createElement("span");
    title.className = "note-title";
    title.textContent = note.title || "無題メモ";

    if (displayMode === "title") {
      button.classList.add("note-item-title-only");
      button.append(title);
      return button;
    }

    const meta = document.createElement("span");
    meta.className = "note-meta";
    meta.textContent = `更新: ${formatDateTime(note.updatedAt)}`;

    const preview = document.createElement("p");
    preview.className = "note-preview";
    preview.textContent = note.body || "本文なし";

    button.append(title, meta, preview);
    return button;
  }

  async function renderRoutines() {
    try {
      await renderRoutineDrafts();
      const routines = await window.TMTDB.getAllRoutines();
      await syncAutoRoutineTodos(routines);
      const today = getTodayString();
      const dueRoutines = getDueRoutines(routines, today);
      const filteredRoutines = filterRoutines(routines, today);

      populateRoutineCategoryFilters(routines);
      elements.routineFilter.value = state.routineFilter;
      elements.routineDisplayMode.value = state.routineDisplayMode;
      elements.routineCategoryFilter.value = state.routineCategoryFilter;
      const titleOnly = state.routineDisplayMode === "title";
      renderRoutineCards(elements.dueRoutineList, dueRoutines, { titleOnly, emptyText: "今日やるルーチンはありません。" });
      renderRoutineCards(elements.routineList, filteredRoutines, { titleOnly, emptyText: "条件に合うルーチンはありません。" });
      elements.addAllDueTodos.disabled = !dueRoutines.length;
    } catch (error) {
      showMessage("ルーチン一覧の読み込みに失敗しました。", true);
    }
  }

  function getDueRoutines(routines, today) {
    return routines
      .filter((routine) => routine.isActive && routine.nextDueDate && routine.nextDueDate <= today)
      .sort(compareRoutines);
  }

  function filterRoutines(routines, today) {
    return routines.filter((routine) => {
      const categoryOk = state.routineCategoryFilter === "all" || routine.category === state.routineCategoryFilter;
      if (!categoryOk) return false;

      if (state.routineFilter === "due") return routine.isActive && routine.nextDueDate && routine.nextDueDate <= today;
      if (state.routineFilter === "overdue") return routine.isActive && routine.nextDueDate && routine.nextDueDate < today;
      if (state.routineFilter === "active") return routine.isActive;
      if (state.routineFilter === "inactive") return !routine.isActive;
      return true;
    }).sort(compareRoutines);
  }

  function compareRoutines(a, b) {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (!a.nextDueDate && b.nextDueDate) return 1;
    if (a.nextDueDate && !b.nextDueDate) return -1;
    return String(a.nextDueDate || "").localeCompare(String(b.nextDueDate || "")) || a.title.localeCompare(b.title);
  }

  function populateRoutineCategoryFilters(routines) {
    const categories = Array.from(new Set([...DEFAULT_CATEGORIES, ...routines.map((routine) => routine.category).filter(Boolean)]));
    const current = elements.routineCategoryFilter.value || state.routineCategoryFilter;

    elements.routineCategoryFilter.innerHTML = "";
    const allOption = document.createElement("option");
    allOption.value = "all";
    allOption.textContent = "すべて";
    elements.routineCategoryFilter.append(allOption);

    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      elements.routineCategoryFilter.append(option);
    });

    state.routineCategoryFilter = categories.includes(current) || current === "all" ? current : "all";
  }

  function renderRoutineCards(container, routines, options = {}) {
    container.innerHTML = "";

    if (!routines.length) {
      container.append(createEmptyState(options.emptyText || "ルーチンはありません。"));
      return;
    }

    routines.forEach((routine) => container.append(createRoutineItem(routine, options)));
  }

  function createRoutineItem(routine, options = {}) {
    if (options.titleOnly) {
      const row = createRoutineActionButton(routine.title, "edit", routine.id, "routine-title-only", false);
      row.setAttribute("aria-label", `${routine.title}を開く`);
      return row;
    }
    const today = getTodayString();
    const dueState = getRoutineDueState(routine, today);
    const item = document.createElement("article");
    item.className = `routine-item ${dueState.kind === "overdue" ? "is-overdue" : ""} ${routine.isActive ? "" : "is-inactive"}`;

    const mainLine = document.createElement("div");
    mainLine.className = "routine-main-line";

    const title = document.createElement("div");
    title.className = "routine-title";
    title.textContent = routine.title;

    const chip = document.createElement("span");
    chip.className = `routine-chip is-${dueState.kind}`;
    chip.textContent = dueState.label;
    mainLine.append(title, chip);

    const metaLine = document.createElement("div");
    metaLine.className = "routine-meta-line";
    metaLine.append(
      createTextSpan(`カテゴリ: ${routine.category}`),
      createTextSpan(`次回: ${formatRoutineDue(routine)}`),
      createTextSpan(`繰り返し: ${formatRoutineRepeat(routine)}`)
    );

    const actions = document.createElement("div");
    actions.className = "routine-actions";
    actions.append(
      createRoutineActionButton("実施済み", "done", routine.id, "primary-button", !routine.isActive),
      createRoutineActionButton("ToDoへ追加", "todo", routine.id, "secondary-button", !routine.isActive),
      createRoutineActionButton("編集", "edit", routine.id, "secondary-button compact", false)
    );

    item.append(mainLine, metaLine);

    if (!options.compact) {
      item.append(actions);
    } else {
      const compactActions = document.createElement("div");
      compactActions.className = "routine-actions";
      compactActions.append(
        createRoutineActionButton("実施済み", "done", routine.id, "primary-button", !routine.isActive),
        createRoutineActionButton("ToDoへ追加", "todo", routine.id, "secondary-button", !routine.isActive),
        createRoutineActionButton("編集", "edit", routine.id, "secondary-button compact", false)
      );
      item.append(compactActions);
    }

    return item;
  }

  function createTextSpan(text) {
    const span = document.createElement("span");
    span.textContent = text;
    return span;
  }

  function createRoutineActionButton(text, action, routineId, className, disabled) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.dataset.routineAction = action;
    button.dataset.routineId = routineId;
    button.textContent = text;
    button.disabled = disabled;
    return button;
  }

  function getRoutineDueState(routine, today) {
    if (!routine.isActive) {
      return { kind: "inactive", label: "無効" };
    }

    if (!routine.nextDueDate) {
      return { kind: "upcoming", label: "予定日なし" };
    }

    if (routine.nextDueDate < today) {
      return { kind: "overdue", label: "期限超過" };
    }

    if (routine.nextDueDate === today) {
      return { kind: "today", label: "今日" };
    }

    return { kind: "upcoming", label: "予定" };
  }

  function formatRoutineDue(routine) {
    const dateLabel = routine.nextDueDate || "未設定";
    return routine.defaultTime ? `${dateLabel} ${routine.defaultTime}` : dateLabel;
  }

  function formatRoutineRepeat(routine) {
    if (routine.repeatType === "everyNDays") {
      return `${routine.intervalDays || 1}日ごと`;
    }

    if (routine.repeatType === "weekly") {
      const labels = WEEKDAYS.filter((day) => routine.daysOfWeek?.includes(day.value)).map((day) => day.label).join("・");
      return `毎週 ${labels || "曜日未設定"}`;
    }

    if (routine.repeatType === "monthly") {
      return `毎月 ${routine.dayOfMonth || 1}日`;
    }

    return REPEAT_LABELS[routine.repeatType] || "毎日";
  }

  async function handleRoutineListAction(event) {
    const button = event.target.closest("[data-routine-action]");

    if (!button) {
      return;
    }

    const routineId = button.dataset.routineId;
    const action = button.dataset.routineAction;

    if (action === "edit") {
      navigate(`routine-${encodeURIComponent(routineId)}`);
      return;
    }

    if (action === "done") {
      await markRoutineDone(routineId);
      return;
    }

    if (action === "todo") {
      const routine = await window.TMTDB.getRoutine(routineId);
      if (routine) {
        await addRoutineToTodayTodo(routine, { confirmDuplicate: true, navigateToTodo: true });
      }
    }
  }

  async function markRoutineDone(routineId) {
    try {
      const routine = await window.TMTDB.getRoutine(routineId);

      if (!routine) {
        showMessage("ルーチンが見つかりません。", true);
        return;
      }

      const today = getTodayString();
      const nextDueDate = calculateNextDueDate(routine, today);
      const savedRoutine = await window.TMTDB.saveRoutine({
        ...routine,
        lastDoneDate: today,
        nextDueDate
      });

      await window.TMTDB.addRoutineHistory(savedRoutine.id, today);
      showMessage("実施済みにしました。");
      renderHome();
      renderRoutines();
      if (state.editingRoutineId === routineId) {
        state.editingRoutine = savedRoutine;
        loadRoutineEditor();
      }
    } catch (error) {
      showMessage("ルーチンの更新に失敗しました。", true);
    }
  }

  async function addRoutineToTodayTodo(routine, options = {}) {
    const targetDate = options.date || getRoutineTodoDate(routine);

    if (!isRoutineOccurrenceAllowed(routine, targetDate)) {
      showMessage("このルーチンの期間外なのでToDoは追加しませんでした。", true);
      return false;
    }

    const todos = await window.TMTDB.getTodosByDate(targetDate);
    const duplicate = todos.find((todo) => isSameRoutineOccurrence(todo, routine, targetDate));

    if (duplicate && options.confirmDuplicate && !confirm(`${targetDate} にこのルーチンのToDoがすでにあります。追加しますか？`)) {
      return false;
    }

    if (duplicate && options.skipDuplicate) {
      return false;
    }

    await window.TMTDB.addTodo(routine.title, targetDate, routine.defaultTime || "", {
      routineId: routine.id,
      routineDate: targetDate,
      createdByRoutine: true,
      subtasks: window.TMTDB.freshSubtasks(routine.subtasks, { fromRoutine: true })
    });
    setSelectedDate(targetDate);
    if (!options.silent) {
      showMessage(`${targetDate} のToDoへ追加しました。`);
    }
    renderTodo();
    renderHome();
    if (options.navigateToTodo) {
      navigate("todo");
    }
    return true;
  }

  function getRoutineTodoDate(routine) {
    const today = getTodayString();
    const firstDate = routine.nextDueDate && routine.nextDueDate >= today ? routine.nextDueDate : today;
    if (!isWeeklyRoutineDay(routine, firstDate)) {
      return getNextWeeklyDate(firstDate, routine.daysOfWeek);
    }
    return firstDate;
  }

  async function addRoutineOccurrencesToTodos(routine, options = {}) {
    const dates = getRoutineTodoExpansionDates(routine);
    let added = 0;
    let skipped = 0;

    for (const date of dates) {
      const todos = await window.TMTDB.getTodosByDate(date);
      const duplicate = todos.some((todo) => isSameRoutineOccurrence(todo, routine, date));

      if (duplicate) {
        skipped += 1;
        continue;
      }

      await window.TMTDB.addTodo(routine.title, date, routine.defaultTime || "", {
        routineId: routine.id,
        routineDate: date,
        createdByRoutine: true,
        routineAutoGenerated: true,
        subtasks: window.TMTDB.freshSubtasks(routine.subtasks, { fromRoutine: true })
      });
      added += 1;
    }

    if (dates.length && !options.keepSelectedDate) {
      setSelectedDate(dates[0]);
    }

    if (!options.skipRender) {
      renderTodo();
      renderHome();
    }

    return { added, skipped, dates };
  }

  async function syncAutoRoutineTodos(routines) {
    for (const routine of routines) {
      if (!routine.isActive || !routine.autoCreateTodo || !routine.nextDueDate) {
        continue;
      }

      await addRoutineOccurrencesToTodos(routine, {
        keepSelectedDate: true,
        skipRender: true
      });
    }
  }

  function isSameRoutineOccurrence(todo, routine, date) {
    if (todo.routineId) {
      return todo.routineId === routine.id && (todo.routineDate || todo.date) === date;
    }
    return todo.date === date && todo.title === routine.title
      && (todo.time || '') === (routine.defaultTime || '');
  }

  function getRoutineTodoExpansionDates(routine) {
    const startDate = getRoutineTodoDate(routine);
    const endDate = getRoutineTodoExpansionEndDate(routine, startDate);
    const dates = [];
    let currentDate = startDate;
    const excludedTodoDates = new Set(Array.isArray(routine.excludedTodoDates) ? routine.excludedTodoDates : []);

    for (let count = 0; count < ROUTINE_TODO_EXPANSION_LIMIT; count += 1) {
      if (!currentDate || currentDate > endDate) {
        break;
      }

      if (isRoutineOccurrenceAllowed(routine, currentDate) && !excludedTodoDates.has(currentDate)) {
        dates.push(currentDate);
      }

      if (routine.repeatType === "manual") {
        break;
      }

      const nextDate = calculateNextDueDate(routine, currentDate);
      if (!nextDate || nextDate <= currentDate) {
        break;
      }

      currentDate = nextDate;
    }

    return dates;
  }

  function getRoutineOccurrenceDatesInRange(routine, rangeStartDate, rangeEndDate) {
    const seedDate = routine.startDate || routine.nextDueDate;
    const dates = [];

    if (!seedDate || seedDate > rangeEndDate) {
      return dates;
    }

    let currentDate = seedDate;

    for (let count = 0; count < 1000; count += 1) {
      if (!currentDate || currentDate > rangeEndDate) {
        break;
      }

      if (currentDate >= rangeStartDate && isRoutineOccurrenceAllowed(routine, currentDate)) {
        dates.push(currentDate);
      }

      if (routine.repeatType === "manual") {
        break;
      }

      const nextDate = calculateNextDueDate(routine, currentDate);
      if (!nextDate || nextDate <= currentDate) {
        break;
      }

      currentDate = nextDate;
    }

    return dates;
  }

  function getRoutineTodoExpansionEndDate(routine, startDate) {
    const defaultEndDate = addDays(startDate, ROUTINE_TODO_EXPANSION_DAYS);

    if (routine.endDate && routine.endDate < defaultEndDate) {
      return routine.endDate;
    }

    return defaultEndDate;
  }

  function isRoutineOccurrenceAllowed(routine, date) {
    if (!date) {
      return false;
    }

    if (routine.startDate && date < routine.startDate) {
      return false;
    }

    if (routine.endDate && date > routine.endDate) {
      return false;
    }

    return isWeeklyRoutineDay(routine, date);
  }

  function isWeeklyRoutineDay(routine, date) {
    if (routine.repeatType !== 'weekly' || !routine.daysOfWeek?.length) return true;
    return routine.daysOfWeek.includes(WEEKDAYS[parseDate(date).getDay()].value);
  }

  async function addAllDueRoutinesToTodo() {
    try {
      const today = getTodayString();
      const [routines, todos] = await Promise.all([
        window.TMTDB.getAllRoutines(),
        window.TMTDB.getTodosByDate(today)
      ]);
      const dueRoutines = getDueRoutines(routines, today);
      let added = 0;
      let skipped = 0;

      for (const routine of dueRoutines) {
        if (!isWeeklyRoutineDay(routine, today)) continue;
        if (todos.some((todo) => isSameRoutineOccurrence(todo, routine, today))) {
          skipped += 1;
          continue;
        }

        const addedTodo = await window.TMTDB.addTodo(routine.title, today, routine.defaultTime || "", {
          routineId: routine.id,
          routineDate: today,
          createdByRoutine: true,
          subtasks: window.TMTDB.freshSubtasks(routine.subtasks, { fromRoutine: true })
        });
        todos.push(addedTodo);
        added += 1;
      }

      setSelectedDate(today);
      showMessage(`今日のToDoへ${added}件追加しました。${skipped ? ` 重複 ${skipped}件はスキップしました。` : ""}`);
      renderTodo();
      renderHome();
      renderRoutines();
      navigate("todo");
    } catch (error) {
      showMessage("ルーチンの一括ToDo追加に失敗しました。", true);
    }
  }

  function renderWeekdayInputs() {
    elements.routineWeekdayList.innerHTML = "";
    elements.routineWeekdayList.setAttribute('role', 'group');
    elements.routineWeekdayList.setAttribute('aria-labelledby', 'routine-weekday-label');
    WEEKDAYS.forEach((day) => {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = day.value;
      checkbox.name = "routine-weekday";
      label.append(checkbox, day.label);
      elements.routineWeekdayList.append(label);
    });
  }

  // A stable key keeps inputs separate from "routine-new" and reopens the same
  // draft or registered routine without modifying the original ToDo.
  const FROM_TODO = "from-todo-";

  async function openTodoRoutine(todoId) {
    const route = location.hash;
    try {
      const todo = await window.TMTDB.getTodo(todoId);
      if (!todo) throw new Error("Missing ToDo");
      const linked = todo.routineId && await window.TMTDB.getRoutine(todo.routineId);
      if (location.hash !== route) return;
      navigate("routine-" + encodeURIComponent(linked?.id || FROM_TODO + todo.id));
    } catch (error) {
      showMessage("元のToDoを読み込めませんでした。もう一度お試しください。", true);
    }
  }

  function routineFromTodo(todo) {
    const today = getTodayString();
    const next = addDays(todo.date > today ? todo.date : today, 1);
    return {
      ...createDefaultRoutine(),
      title: todo.title, description: todo.details || "", defaultTime: todo.time || "",
      nextDueDate: next, startDate: next, dayOfMonth: parseDate(next).getDate(),
      subtasks: window.TMTDB.freshSubtasks(todo.subtasks)
    };
  }

  async function loadRoutineEditor() {
    const hint = document.getElementById("routine-from-todo-hint");
    hint.hidden = true;
    populateRoutineCategorySelect([]);

    try {
      const routines = await window.TMTDB.getAllRoutines();
      populateRoutineCategorySelect(routines);

      const id = state.editingRoutineId;
      const routine = id ? await window.TMTDB.getRoutine(id) : null;
      if (!id || (!routine && id.startsWith(FROM_TODO))) {
        const todo = id ? await window.TMTDB.getTodo(id.slice(FROM_TODO.length)) : null;
        if (id && !todo) {
          showMessage("元のToDoが見つかりません。", true);
          navigate("todo");
          return;
        }
        state.editingRoutine = null;
        fillRoutineForm(todo ? routineFromTodo(todo) : createDefaultRoutine());
        hint.hidden = !todo;
        elements.routineEditorTitle.textContent = todo ? "ToDoからルーチンを作成" : "ルーチンを作成";
        if (todo) window.scrollTo({ top: 0, behavior: "instant" });
        elements.routineDeleteButton.disabled = true;
        elements.routineToggleActiveButton.disabled = true;
        elements.routineHistorySection.hidden = true;
        await restoreRoutineInputs();
        renderRoutineFormSubtasks();
        return;
      }

      if (!routine) {
        showMessage("ルーチンが見つかりません。", true);
        navigate("routines");
        return;
      }

      state.editingRoutine = routine;
      fillRoutineForm(routine);
      elements.routineEditorTitle.textContent = "ルーチンを編集";
      elements.routineDeleteButton.disabled = false;
      elements.routineToggleActiveButton.disabled = false;
      elements.routineToggleActiveButton.textContent = routine.isActive ? "無効化" : "有効化";
      elements.routineToggleActiveButton.disabled = routine.isDraft === true;
      await restoreRoutineInputs();
      renderRoutineFormSubtasks();
      await renderRoutineHistory(routine.id);
    } catch (error) {
      showMessage("ルーチン編集画面の読み込みに失敗しました。", true);
    }
  }

  function populateRoutineCategorySelect(routines) {
    const categories = Array.from(new Set([...DEFAULT_CATEGORIES, ...routines.map((routine) => routine.category).filter(Boolean)]));
    elements.routineCategorySelect.innerHTML = "";

    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      elements.routineCategorySelect.append(option);
    });
  }

  function createDefaultRoutine() {
    return {
      title: "",
      category: DEFAULT_CATEGORIES[0],
      description: "",
      repeatType: "daily",
      intervalDays: 7,
      daysOfWeek: [],
      dayOfMonth: new Date().getDate(),
      startDate: getTodayString(),
      endDate: "",
      lastDoneDate: "",
      nextDueDate: getTodayString(),
      defaultTime: "",
      isActive: true,
      autoCreateTodo: true
    };
  }

  function fillRoutineForm(routine) {
    state.routineFormSubtasks = window.TMTDB.normalizeSubtasks(routine.subtasks);
    elements.routineTitleInput.value = routine.title || "";
    elements.routineCategorySelect.value = DEFAULT_CATEGORIES.includes(routine.category) ? routine.category : "その他";
    elements.routineCategoryCustom.value = DEFAULT_CATEGORIES.includes(routine.category) ? "" : routine.category || "";
    elements.routineDescriptionInput.value = routine.description || "";
    elements.routineRepeatType.value = routine.repeatType || "daily";
    elements.routineNextDateInput.value = routine.nextDueDate || getTodayString();
    elements.routineEndDateInput.value = routine.endDate || "";
    elements.routineIntervalInput.value = routine.intervalDays || 7;
    elements.routineDayMonthInput.value = routine.dayOfMonth || 1;
    elements.routineTimeInput.value = routine.defaultTime || "";
    elements.routineLastDoneInput.value = routine.lastDoneDate || "";
    elements.routineActiveInput.checked = routine.isActive !== false;
    elements.routineAutoTodoInput.checked = routine.autoCreateTodo === true;
    document.querySelectorAll("input[name='routine-weekday']").forEach((checkbox) => {
      checkbox.checked = routine.repeatType === 'weekly' && Array.isArray(routine.daysOfWeek) && routine.daysOfWeek.includes(checkbox.value);
    });
    syncRoutineRepeatFields();
  }

  function renderRoutineFormSubtasks() {
    const inputOwnerId = state.editingRoutineId;
    window.TMTSubtasks.editor(document.getElementById('routine-form-subtasks'), {
      kind: 'routine',
      owner: { id: inputOwnerId, subtasks: state.routineFormSubtasks },
      saveChange: async (change, owner) => {
        state.isSavingRoutineSubtasks = true;
        const controls = Array.from(elements.routineForm.querySelectorAll('input,select,textarea'));
        controls.push(document.getElementById('routine-submit-button'));
        const disabled = controls.map(control => control.disabled);
        controls.forEach(control => control.disabled = true);
        try {
          let items = window.TMTDB.normalizeSubtasks(owner.subtasks);
          if (change.action === 'reorder') {
            items = window.TMTDB.reorderSubtasks(items, change);
          } else if (change.action === 'add') {
            items.push({ title: change.title, done: false });
          } else {
            const index = items.findIndex(item => item.id === change.id);
            if (index < 0) throw new Error('SubToDo not found');
            if (change.action === 'delete') items.splice(index, 1);
            else if (change.action === 'title') items[index].title = change.title;
            else throw new Error('Unsupported template action');
          }
          const subtasks = window.TMTDB.normalizeSubtasks(items);
          await window.TMTDB.saveRoutineInputs(inputOwnerId, collectRoutineInputs(subtasks));
          return { ...owner, subtasks };
        } finally {
          state.isSavingRoutineSubtasks = false;
          controls.forEach((control, index) => control.disabled = disabled[index]);
        }
      },
      onSaved: saved => {
        if (state.currentView === 'routine-editor' && state.editingRoutineId === inputOwnerId) {
          state.routineFormSubtasks = saved.subtasks;
        }
      }
    });
  }

  function syncRoutineRepeatFields() {
    const repeatType = elements.routineRepeatType.value;
    elements.routineIntervalGroup.hidden = repeatType !== "everyNDays";
    elements.routineWeeklyGroup.hidden = false;
    elements.routineMonthlyGroup.hidden = repeatType !== "monthly";
    const labels = Array.from(elements.routineWeekdayList.querySelectorAll('input:checked')).map(input => WEEKDAYS.find(day => day.value === input.value)?.label).filter(Boolean);
    document.getElementById('routine-weekday-summary').textContent = repeatType === 'weekly'
      ? (labels.length ? `毎週 ${labels.join('・')}曜日に実施` : '実施する曜日を1つ以上選んでください。')
      : '曜日指定は未使用です。毎日・N日ごと・毎月の設定と重ねては指定しません。';
    updateRoutineEndWarning();
  }

  function getRoutineEndWarning(routine) {
    const end = routine.endDate;
    const today = getTodayString();
    if (!routine.isActive || !routine.autoCreateTodo || !end || end > today) return "";
    const outcome = end < today ? "終了日が過ぎているため、今日以降のToDoは作られません。"
      : "終了日が今日のため、明日以降のToDoは作られません。";
    return `${outcome} 終了日：${end}。続けたい場合は、終了日を空欄にするか、先の日付に変更してください。`;
  }

  function updateRoutineEndWarning() {
    const notice = document.getElementById("routine-end-warning");
    if (!notice) return;
    const message = getRoutineEndWarning({ endDate: elements.routineEndDateInput.value,
      isActive: elements.routineActiveInput.checked, autoCreateTodo: elements.routineAutoTodoInput.checked });
    notice.textContent = message;
    notice.hidden = !message;
  }

  async function buildRoutineTodoSyncPlan(routine) {
    const today = getTodayString();
    const allTodos = await window.TMTDB.getAllTodos();
    const relatedTodos = allTodos
      .filter((todo) => {
        if (todo.routineId !== routine.id || (todo.createdByRoutine !== true && !todo.routineDate)) {
          return false;
        }

        const scheduleDate = todo.routineDate || todo.date;
        return Boolean(
          (scheduleDate && scheduleDate >= today)
          || (todo.date && todo.date >= today)
        );
      })
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    const shouldReschedule = routine.isActive && routine.autoCreateTodo && routine.nextDueDate;
    const desiredDates = shouldReschedule ? getRoutineTodoExpansionDates(routine) : [];
    const desiredDateSet = new Set(desiredDates);
    const completedDates = new Set();
    const doingDates = new Set();
    const retainedDates = new Set();
    const updates = [];
    const deleteIds = [];
    let conflictCount = 0;
    let manualCount = 0;

    relatedTodos.forEach((todo) => {
      const scheduleDate = todo.routineDate || todo.date;
      if (todo.status === "done") completedDates.add(scheduleDate);
      if (todo.status === "doing") doingDates.add(scheduleDate);
    });

    relatedTodos.forEach((todo) => {
      const scheduleDate = todo.routineDate || todo.date;
      const isExplicitManualOccurrence = Object.prototype.hasOwnProperty.call(todo, "routineAutoGenerated")
        && todo.routineAutoGenerated === false;

      if (todo.status === "done") return;

      if (isExplicitManualOccurrence) {
        manualCount += 1;
        if (desiredDateSet.has(scheduleDate)) retainedDates.add(scheduleDate);
        if (todo.title !== routine.title || String(todo.time || "") !== String(routine.defaultTime || "")) {
          updates.push({
            ...todo,
            title: routine.title,
            time: routine.defaultTime || ""
          });
        }
        return;
      }

      if (todo.status === "doing" || !shouldReschedule) {
        if (desiredDateSet.has(scheduleDate)) retainedDates.add(scheduleDate);
        if (todo.title !== routine.title || String(todo.time || "") !== String(routine.defaultTime || "")) {
          updates.push({
            ...todo,
            title: routine.title,
            time: routine.defaultTime || ""
          });
        }
        return;
      }

      if (todo.status !== "todo") return;

      if (completedDates.has(scheduleDate) || doingDates.has(scheduleDate)) {
        deleteIds.push(todo.id);
        return;
      }

      if (desiredDateSet.has(scheduleDate) && !retainedDates.has(scheduleDate)) {
        retainedDates.add(scheduleDate);
        const nextTodo = {
          ...todo,
          date: scheduleDate,
          title: routine.title,
          time: routine.defaultTime || "",
          routineDate: scheduleDate,
          createdByRoutine: true,
          routineAutoGenerated: true
        };
        if (
          todo.date !== nextTodo.date
          || todo.title !== nextTodo.title
          || String(todo.time || "") !== String(nextTodo.time || "")
          || todo.routineDate !== nextTodo.routineDate
          || todo.createdByRoutine !== true
          || todo.routineAutoGenerated !== true
        ) {
          updates.push(nextTodo);
        }
        return;
      }

      deleteIds.push(todo.id);
    });

    const unrelatedTodoKeys = new Set(
      allTodos
        .filter((todo) => !todo.routineId && todo.date)
        .map((todo) => JSON.stringify([todo.date, todo.title || "", todo.time || ""]))
    );
    const additions = [];

    desiredDates.forEach((date) => {
      if (retainedDates.has(date) || completedDates.has(date) || doingDates.has(date)) return;
      if (unrelatedTodoKeys.has(JSON.stringify([date, routine.title, routine.defaultTime || ""]))) {
        conflictCount += 1;
        return;
      }
      additions.push({
        date,
        title: routine.title,
        time: routine.defaultTime || "",
        routineId: routine.id,
        routineDate: date,
        createdByRoutine: true,
        routineAutoGenerated: true,
        subtasks: window.TMTDB.freshSubtasks(routine.subtasks, { fromRoutine: true })
      });
    });

    // Carry individually entered content to replacement dates; if none remain,
    // keep the old item as a standalone ToDo instead of silently deleting it.
    let keptContentCount = 0;
    relatedTodos.filter(todo => deleteIds.includes(todo.id) && ((todo.subtasks || []).length || String(todo.details || '').trim()))
      .sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(todo => {
        const replacement = additions.shift();
        deleteIds.splice(deleteIds.indexOf(todo.id), 1);
        updates.push(replacement
          ? { ...todo, date: replacement.date, routineDate: replacement.date, title: routine.title, time: routine.defaultTime || '' }
          : { ...todo, routineId: '', routineDate: '', createdByRoutine: false, routineAutoGenerated: false });
        if (!replacement) keptContentCount += 1;
      });

    return {
      updates,
      deleteIds,
      additions,
      desiredDates,
      conflictCount,
      manualCount,
      keptContentCount,
      protectedCount: completedDates.size + doingDates.size,
      rescheduled: Boolean(shouldReschedule)
    };
  }

  function getRoutineSyncMessage(plan) {
    const parts = [
      `変更 ${plan.updates.length}件`,
      `追加 ${plan.additions.length}件`,
      `旧予定の整理 ${plan.deleteIds.length}件`
    ];
    if (plan.conflictCount) parts.push(`同じ名前・日時のToDoとの重複 ${plan.conflictCount}件をスキップ`);
    if (plan.manualCount) parts.push(`手動追加 ${plan.manualCount}件を保護`);
    if (plan.protectedCount) parts.push(`対応中・完了済み ${plan.protectedCount}件を保護`);
    if (plan.keptContentCount) parts.push(`サブToDo・メモのある旧予定 ${plan.keptContentCount}件を通常ToDoとして保持`);
    return `ルーチンを保存し、今日以降のToDoを同期しました（${parts.join("、")}）。`;
  }

  async function handleSaveRoutine(event) {
    event.preventDefault();
    if (state.isSavingRoutine) return;
    if (state.isSavingRoutineSubtasks) {
      showMessage("サブToDoの保存が終わってから、もう一度お試しください。", true);
      return;
    }
    if (document.querySelector('#routine-form-subtasks .subtask-dialog[open]') || document.querySelector('#routine-form-subtasks .subtask-add-form input')?.value.trim()) {
      showMessage("入力中のサブToDoを追加・保存するか、入力を取り消してから進んでください。", true);
      return;
    }
    const routine = collectRoutineForm();
    if (!routine) return;
    const previousId = state.editingRoutineId;
    state.isSavingRoutine = true;
    try {
      const source = previousId ? await window.TMTDB.getRoutine(previousId) : null;
      if (source && !state.editingRoutine) {
        showMessage("別の画面で登録済みです。ルーチンを開き直してください。", true);
        return;
      }
      const existing = source?.isDraft ? source : source ? (await window.TMTDB.getAllRoutines(true)).find(item => item.isDraft && item.draftOf === source.id) : null;
      const draft = await window.TMTDB.saveRoutine({
        ...source, ...existing, ...routine,
        id: existing?.id || (!source && previousId?.startsWith(FROM_TODO) ? previousId : undefined),
        isDraft: true,
        draftOf: existing?.draftOf || (source && !source.isDraft ? source.id : '')
      });
      await clearRoutineInputs(previousId);
      state.editingRoutine = draft;
      state.editingRoutineId = draft.id;
      navigate(`routine-review-${draft.id}`);
    } catch (error) {
      showMessage("途中の内容を保存できませんでした。入力は残しています。", true);
    } finally {
      state.isSavingRoutine = false;
    }
  }

  async function loadRoutineReview() {
    try {
      const draft = await window.TMTDB.getRoutine(state.editingRoutineId);
      if (!draft?.isDraft) { navigate('routines'); return; }
      state.editingRoutine = draft;
      document.getElementById('routine-review-name').textContent = draft.title;
      document.getElementById('routine-review-summary').textContent = `${formatRoutineRepeat(draft)} ／ ${draft.nextDueDate}〜${draft.endDate || '終了日なし'} ／ ${draft.defaultTime || '時刻未定'}`;
      const endWarning = getRoutineEndWarning(draft);
      const notice = document.getElementById('routine-review-warning');
      notice.textContent = endWarning;
      notice.hidden = !endWarning;
      window.TMTSubtasks.editor(document.getElementById('routine-subtasks'), {
        kind: 'routine', owner: draft,
        onSaved: saved => { if (state.editingRoutineId === saved.id) state.editingRoutine = saved; }
      });
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (error) { showMessage('作成途中の内容を読み込めませんでした。', true); }
  }

  async function finalizeRoutineDraft() {
    if (state.isSavingRoutine) return;
    if (document.querySelector('#routine-subtasks .subtask-dialog[open]') || document.querySelector('#routine-subtasks .subtask-add-form input')?.value.trim()) {
      showMessage('入力中のサブToDoを追加・保存するか、入力を取り消してから登録してください。', true);
      return;
    }
    state.isSavingRoutine = true;
    const controls = document.querySelectorAll('#view-routine-review button, #view-routine-review input');
    controls.forEach(control => control.disabled = true);
    try {
      const draft = await window.TMTDB.getRoutine(state.editingRoutineId);
      if (!draft?.isDraft) throw new Error('Draft missing');
      const endWarning = getRoutineEndWarning(draft);
      if (endWarning && !confirm(`${endWarning}\n\nこの終了日のまま登録しますか？\n変更する場合は「キャンセル」を押して基本設定を編集してください。`)) return;
      const original = draft.draftOf ? await window.TMTDB.getRoutine(draft.draftOf) : null;
      if (draft.draftOf && !original) throw new Error('Original routine deleted');
      const routine = { ...draft, id: draft.draftOf || draft.id, isDraft: false, draftOf: '',
        excludedTodoDates: original?.excludedTodoDates || draft.excludedTodoDates };
      const plan = await buildRoutineTodoSyncPlan(routine);
      const result = await window.TMTDB.saveRoutineWithTodoChanges(routine, {
        ...plan, removeDraftId: draft.id, syncSubtasksFromDate: getTodayString()
      });
      await clearRoutineInputs(draft.id);
      state.editingRoutine = result.routine;
      state.editingRoutineId = result.routine.id;
      showMessage(getRoutineSyncMessage(plan) + (result.subtaskAddedCount
        ? ` 作成済みToDoへサブToDoを計${result.subtaskAddedCount}件追加しました。` : "")
        + (result.subtaskRemovedCount ? ` ルーチンから削除したサブToDoを計${result.subtaskRemovedCount}件削除しました。` : ""));
      if (routine.autoCreateTodo && routine.isActive) { setSelectedDate(getRoutineTodoDate(routine)); navigate('todo'); }
      else navigate('routines');
    } catch (error) {
      showMessage('登録できませんでした。作成途中の内容は残っています。再度お試しください。', true);
    } finally {
      state.isSavingRoutine = false;
      controls.forEach(control => control.disabled = false);
    }
  }

  async function renderRoutineDrafts() {
    const drafts = (await window.TMTDB.getAllRoutines(true)).filter(item => item.isDraft);
    const list = document.getElementById('routine-drafts-list');
    list.replaceChildren();
    document.getElementById('routine-drafts-panel').hidden = !drafts.length;
    drafts.forEach(draft => {
      const row = document.createElement('div');
      row.className = 'routine-draft-row';
      const title = document.createElement('span'); title.textContent = draft.title;
      const resume = document.createElement('button'); resume.type = 'button'; resume.className = 'secondary-button compact'; resume.textContent = '続きから';
      resume.addEventListener('click', () => navigate(`routine-review-${draft.id}`));
      const discard = document.createElement('button'); discard.type = 'button'; discard.className = 'secondary-button compact'; discard.textContent = '破棄';
      discard.addEventListener('click', () => discardRoutineDraft(draft.id));
      row.append(title, resume, discard); list.append(row);
    });
  }

  async function discardRoutineDraft(id) {
    if (!confirm('作成途中の内容とサブToDoを破棄しますか？登録済みのルーチンやToDoは残ります。')) return;
    try {
      const draft = await window.TMTDB.getRoutine(id);
      if (!draft?.isDraft) return;
      await window.TMTDB.deleteRoutine(id);
      await clearRoutineInputs(id);
      if (state.currentView === 'routines') renderRoutineDrafts();
      else navigate('routines');
    } catch (error) { showMessage('破棄できませんでした。', true); }
  }

  function collectRoutineInputs(subtasks = state.routineFormSubtasks) {
    const values = {};
    elements.routineForm.querySelectorAll('input[id],select[id],textarea[id]').forEach(el => { values[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
    values.weekdays = Array.from(document.querySelectorAll("input[name='routine-weekday']:checked")).map(el => el.value);
    values.subtasks = window.TMTDB.normalizeSubtasks(subtasks);
    return values;
  }

  async function stashRoutineInputs() {
    if (state.currentView !== 'routine-editor' || state.isSavingRoutineSubtasks) return;
    const values = collectRoutineInputs();
    try { await window.TMTDB.saveRoutineInputs(state.editingRoutineId, values); }
    catch (error) { showMessage('入力途中の自動保存ができません。「内容確認へ（サブToDoも保存）」で保存してください。', true); }
  }
  async function clearRoutineInputs(id) { try { await window.TMTDB.deleteRoutineInputs(id); } catch (error) { showMessage('入力途中の記録を消せませんでした。', true); } }
  async function restoreRoutineInputs() {
    try {
      const values = (await window.TMTDB.getRoutineInputs(state.editingRoutineId))?.values;
      if (!values) return;
      elements.routineForm.querySelectorAll('input[id],select[id],textarea[id]').forEach(el => {
        if (Object.prototype.hasOwnProperty.call(values, el.id)) { if (el.type === 'checkbox') el.checked = values[el.id] === true; else el.value = values[el.id]; }
      });
      document.querySelectorAll("input[name='routine-weekday']").forEach(el => { el.checked = elements.routineRepeatType.value === 'weekly' && (values.weekdays || []).includes(el.value); });
      if (Array.isArray(values.subtasks)) state.routineFormSubtasks = window.TMTDB.normalizeSubtasks(values.subtasks);
      syncRoutineRepeatFields();
      showMessage('入力途中の内容を復元しました。');
    } catch (error) { showMessage('入力途中の内容を復元できませんでした。', true); }
  }

  function collectRoutineForm() {
    const title = elements.routineTitleInput.value.trim();
    const category = elements.routineCategoryCustom.value.trim() || elements.routineCategorySelect.value || "その他";
    const repeatType = elements.routineRepeatType.value;
    const nextDueDate = elements.routineNextDateInput.value;
    const endDate = elements.routineEndDateInput.value || "";
    const intervalDays = Number(elements.routineIntervalInput.value || 1);
    const dayOfMonth = Number(elements.routineDayMonthInput.value || 1);
    const daysOfWeek = repeatType === 'weekly' ? Array.from(document.querySelectorAll("input[name='routine-weekday']:checked")).map((input) => input.value) : [];

    if (!title) {
      showMessage("ルーチン名を入力してください。", true);
      return null;
    }

    if (!nextDueDate) {
      showMessage("初回予定日 / 次回予定日を入力してください。", true);
      return null;
    }

    if (endDate && endDate < nextDueDate) {
      showMessage("終了日は開始日以降にしてください。", true);
      return null;
    }

    if (repeatType === "everyNDays" && (!Number.isFinite(intervalDays) || intervalDays < 1)) {
      showMessage("N日ごとは1以上で入力してください。", true);
      return null;
    }

    if (repeatType === "weekly" && !daysOfWeek.length) {
      showMessage("毎週ルーチンは曜日を選択してください。", true);
      return null;
    }

    if (repeatType === "monthly" && (!Number.isFinite(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31)) {
      showMessage("毎月指定日は1から31で入力してください。", true);
      return null;
    }

    const firstDueDate = repeatType === 'weekly' && !daysOfWeek.includes(WEEKDAYS[parseDate(nextDueDate).getDay()].value)
      ? getNextWeeklyDate(nextDueDate, daysOfWeek) : nextDueDate;
    if (endDate && firstDueDate > endDate) {
      showMessage('指定した期間に、選んだ曜日がありません。曜日か終了日を変更してください。', true);
      return null;
    }

    return {
      title,
      category,
      subtasks: window.TMTDB.normalizeSubtasks(state.routineFormSubtasks),
      description: elements.routineDescriptionInput.value,
      repeatType,
      intervalDays,
      daysOfWeek,
      dayOfMonth,
      startDate: state.editingRoutine?.startDate && state.editingRoutine.startDate <= nextDueDate
        ? state.editingRoutine.startDate
        : nextDueDate,
      endDate,
      lastDoneDate: elements.routineLastDoneInput.value || "",
      nextDueDate: firstDueDate,
      defaultTime: elements.routineTimeInput.value || "",
      isActive: elements.routineActiveInput.checked,
      autoCreateTodo: elements.routineAutoTodoInput.checked
    };
  }

  async function toggleEditingRoutineActive() {
    if (!state.editingRoutine) {
      return;
    }

    try {
      const routineToSave = {
        ...state.editingRoutine,
        isActive: !state.editingRoutine.isActive
      };
      const plan = await buildRoutineTodoSyncPlan(routineToSave);
      const result = await window.TMTDB.saveRoutineWithTodoChanges(routineToSave, plan);
      state.editingRoutine = result.routine;
      fillRoutineForm(state.editingRoutine);
      elements.routineToggleActiveButton.textContent = state.editingRoutine.isActive ? "無効化" : "有効化";
      showMessage(`${state.editingRoutine.isActive ? "ルーチンを有効化しました。" : "ルーチンを無効化しました。"} ${getRoutineSyncMessage(plan)}`);
    } catch (error) {
      showMessage("ルーチン状態の変更に失敗しました。", true);
    }
  }

  async function deleteEditingRoutine(event) {
    event?.preventDefault();
    event?.stopPropagation();

    if (state.isDeletingRoutine) {
      return;
    }

    let routine = state.editingRoutine;

    if (!routine && state.editingRoutineId) {
      routine = await window.TMTDB.getRoutine(state.editingRoutineId);
    }

    if (!routine) {
      showMessage("削除するルーチンが見つかりません。", true);
      navigate("routines");
      return;
    }

    try {
      state.isDeletingRoutine = true;
      elements.routineDeleteButton.disabled = true;
      elements.routineToggleActiveButton.disabled = true;

      const relatedTodos = await getTodosForRoutine(routine.id);
      const deleteRelatedTodos = relatedTodos.length > 0
        ? confirm(`このルーチンを削除しますか？\n\n作成済みのToDoが${relatedTodos.length}件あります。これらと中のサブToDoも一緒に削除しますか？`)
        : confirm("このルーチンを削除しますか？");

      if (!deleteRelatedTodos) {
        return;
      }

      if (relatedTodos.length > 0) {
        await Promise.all(relatedTodos.map((todo) => window.TMTDB.deleteTodo(todo.id)));
      }

      await window.TMTDB.deleteRoutine(routine.id);
      state.editingRoutine = null;
      state.editingRoutineId = null;
      showMessage(relatedTodos.length > 0 ? `ルーチンと関連ToDo ${relatedTodos.length}件を削除しました。` : "ルーチンを削除しました。");
      navigate("routines");
    } catch (error) {
      showMessage("ルーチンの削除に失敗しました。", true);
    } finally {
      state.isDeletingRoutine = false;
      elements.routineDeleteButton.disabled = !state.editingRoutine;
      elements.routineToggleActiveButton.disabled = !state.editingRoutine;
    }
  }

  async function getTodosForRoutine(routineId) {
    const todos = await window.TMTDB.getAllTodos();
    return todos.filter((todo) => todo.routineId === routineId);
  }

  async function renderRoutineHistory(routineId) {
    const histories = await window.TMTDB.getRoutineHistories(routineId);
    elements.routineHistorySection.hidden = false;
    elements.routineHistoryList.innerHTML = "";

    if (!histories.length) {
      elements.routineHistoryList.append(createEmptyState("まだ実施履歴はありません。"));
      return;
    }

    histories.slice(0, 20).forEach((history) => {
      const item = document.createElement("div");
      item.className = "routine-history-item";
      item.textContent = history.doneDate;
      elements.routineHistoryList.append(item);
    });
  }

  function calculateNextDueDate(routine, doneDate) {
    if (routine.repeatType === "manual") {
      return routine.nextDueDate || "";
    }

    if (routine.repeatType === "daily") {
      return addDays(doneDate, 1);
    }

    if (routine.repeatType === "everyNDays") {
      return addDays(doneDate, Math.max(1, Number(routine.intervalDays || 1)));
    }

    if (routine.repeatType === "weekly") {
      return getNextWeeklyDate(doneDate, routine.daysOfWeek || []);
    }

    if (routine.repeatType === "monthly") {
      return getNextMonthlyDate(doneDate, Number(routine.dayOfMonth || 1));
    }

    return routine.nextDueDate || "";
  }

  function getNextWeeklyDate(doneDate, daysOfWeek) {
    const selected = daysOfWeek.length ? daysOfWeek : [WEEKDAYS[parseDate(doneDate).getDay()].value];

    for (let offset = 1; offset <= 14; offset += 1) {
      const candidate = parseDate(addDays(doneDate, offset));
      const weekday = WEEKDAYS[candidate.getDay()].value;
      if (selected.includes(weekday)) {
        return toDateString(candidate);
      }
    }

    return addDays(doneDate, 7);
  }

  function getNextMonthlyDate(doneDate, dayOfMonth) {
    const base = parseDate(doneDate);
    const targetDay = Math.min(31, Math.max(1, dayOfMonth));

    for (let offset = 1; offset <= 24; offset += 1) {
      const monthStart = new Date(base.getFullYear(), base.getMonth() + offset, 1);
      const daysInTargetMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
      const candidate = new Date(monthStart.getFullYear(), monthStart.getMonth(), Math.min(targetDay, daysInTargetMonth));
      if (candidate > base) {
        return toDateString(candidate);
      }
    }

    return addDays(doneDate, 30);
  }

  async function exportBackup() {
    try {
      const backup = await window.TMTDB.getBackupData();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `today-memo-todo-backup-${getCompactDate()}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showMessage("バックアップを出力しました。");
    } catch (error) {
      showMessage("バックアップ出力に失敗しました。", true);
    }
  }

  function importBackup() {
    const file = elements.importFile.files[0];

    if (!file) {
      return;
    }

    const reader = new FileReader();

    reader.onload = async () => {
      try {
        const backup = JSON.parse(reader.result);

        if (!backup || !Array.isArray(backup.todos) || !Array.isArray(backup.notes)) {
          throw new Error("Invalid backup");
        }

        const ok = confirm("現在のデータをすべて削除し、バックアップ内容に置き換えます。よろしいですか？");

        if (!ok) {
          return;
        }

        await window.TMTDB.replaceAllData(backup);
        showMessage("バックアップを復元しました。");
        renderHome();
        renderTodo();
        renderNotes();
        renderRoutines();
      } catch (error) {
        showMessage("バックアップ復元に失敗しました。JSONファイルを確認してください。", true);
      } finally {
        elements.importFile.value = "";
      }
    };

    reader.onerror = () => {
      showMessage("ファイルの読み込みに失敗しました。", true);
      elements.importFile.value = "";
    };

    reader.readAsText(file);
  }

  function createEmptyState(text) {
    const div = document.createElement("div");
    div.className = "empty-state";
    div.textContent = text;
    return div;
  }

  function createTitleFromBody(body) {
    const firstLine = body.trim().split(/\r?\n/).find(Boolean);
    return firstLine ? firstLine.slice(0, 30) : "無題メモ";
  }

  function showMessage(text, isError) {
    elements.message.textContent = text;
    elements.message.hidden = false;
    elements.message.classList.toggle("is-error", Boolean(isError));

    clearTimeout(showMessage.timer);
    showMessage.timer = setTimeout(() => {
      elements.message.hidden = true;
    }, 3200);
  }

  function getTodayString() {
    const date = new Date();
    return toDateString(date);
  }

  function parseDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function toDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function addDays(dateString, amount) {
    const date = parseDate(dateString);
    date.setDate(date.getDate() + amount);
    return toDateString(date);
  }

  function buildDateString(year, month, day) {
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function getDaysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  function getCompactDate() {
    return getTodayString().replaceAll("-", "");
  }

  function formatDate(value) {
    const date = new Date(`${value}T00:00:00`);
    return new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "short"
    }).format(date);
  }

  function formatDateTime(value) {
    const date = new Date(value);
    return new Intl.DateTimeFormat("ja-JP", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
  }
})();

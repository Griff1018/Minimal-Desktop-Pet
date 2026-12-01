// 页面用的 window.api：由 Rust 在每个窗口创建时作为初始化脚本注入（不在 HTML 里引用）。
// 命令 → src-tauri/src/main.rs 的 mod cmd（新命令也要加进 generate_handler!）；事件 → Rust 的 bc() / to_pet()。
(() => {
  if (window.api || !window.__TAURI_INTERNALS__) return;
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args || {});
  const fire = (cmd, args) => void call(cmd, args).catch(() => {});
  const on = (ch) => (cb) => {
    window.__TAURI__.event.listen(ch, (e) => cb(e.payload));
  };
  // 窗口刚打开时主进程推的第一条消息可能早于页面注册监听：先监听，再主动拉一次
  const onWithPull = (ch, pullCmd) => (cb) => {
    on(ch)(cb);
    call(pullCmd).then((v) => v && cb(v)).catch(() => {});
  };
  const toB64 = (buf) => {
    const u8 = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  };

  window.api = {
    getTasks: () => call('tasks_get'),
    addTask: (t) => call('tasks_add', { t }),
    updateTask: (id, patch) => call('tasks_update', { id, patch }),
    completeTask: (id) => call('tasks_complete', { id }),
    deleteTask: (id) => call('tasks_delete', { id }),
    clearDone: () => call('tasks_clear_done'),

    pickFiles: () => call('dialog_files'),
    pickImages: () => call('dialog_images'),
    importImage: (p) => call('image_import', { p }),
    saveImageBuffer: (buf, ext) => call('image_save', { data: toB64(buf), ext: String(ext || 'png') }),
    // WebView2 拿不到拖进来的文件的路径；管理窗口会改用文件内容（图片、.ics）
    pathForFile: () => '',

    openTarget: (t) => call('open_target', { t: String(t) }),
    openImage: (n) => call('open_image', { n: String(n) }),

    getSettings: () => call('settings_get'),
    setSettings: (p) => call('settings_set', { patch: p }),
    getSprites: () => call('sprites_get'),

    mediaWatch: (v) => fire('media_watch', { on: !!v }),
    onMediaInfo: on('media:info'),
    mediaKey: (name) => fire('media_key', { name: String(name) }),
    dragStart: () => fire('pet_drag_start'),
    resizeStart: (sign) => fire('pet_resize_start', { sign: +sign || 1 }),
    getEnv: () => call('pet_get_env'),
    setSide: (s) => call('pet_set_side', { side: String(s) }),
    loopEnd: () => fire('pet_loop_end'),
    resizeBy: (d) => fire('pet_resize_by', { delta: +d || 0 }),
    ignoreMouse: (v) => fire('pet_ignore_mouse', { ignore: !!v }),
    petMenu: () => fire('pet_menu'),
    openManager: () => fire('manager_open'),
    openTaskWindow: (id) => fire('task_open_window', { id: String(id) }),

    getCourses: () => call('courses_get'),
    addCourses: (list) => call('courses_add', { list: [].concat(list) }),
    updateCourse: (id, patch) => call('courses_update', { id, patch }),
    deleteCourse: (id) => call('courses_delete', { id }),
    clearCourses: () => call('courses_clear'),
    importCourses: (payload) => call('courses_import', { payload }),
    pickIcs: () => call('dialog_ics'),

    onTasks: on('tasks'),
    onCourses: on('courses'),
    onSettings: on('settings'),
    onSprites: on('sprites'),
    onTaskCompleted: on('task-completed'),
    onToggleBubble: on('toggle-bubble'),
    onBehavior: on('behavior'),
    onPetAction: on('pet:action'),
    getBehavior: () => call('behavior_get'),
    quickOpen: () => fire('quick_open'),
    quickClose: () => fire('quick_close'),
    onQuickShow: onWithPull('quick:show', 'quick_pending'),
    onTaskAdded: on('task-added'),
    hotkeyStatus: () => call('hotkeys_status'),
    scheduleWake: (ts) => fire('care_schedule', { ts: +ts || 0 }),
    onCareWake: on('care:wake'),
    nativeNotify: (n) => fire('notify_native', { n }),
    onOpenTask: on('pet:openTask'),
    getPersona: () => call('persona_get'),
    onPersona: on('persona'),
    editPersona: () => call('persona_edit'),
    setPersona: (p) => call('persona_set', { patch: p }),
    importPack: () => call('persona_import'),
    openPetDir: () => call('pet_open_dir'),
    profilesList: () => call('profiles_list'),
    profilesSwitch: (id) => call('profiles_switch', { id: String(id || '') }),
    profilesCreate: (name) => call('profiles_create', { name: String(name || '') }),
    profilesDelete: (id) => call('profiles_delete', { id: String(id || '') }),
    profilesOpenDir: (id) => call('profiles_open_dir', { id: String(id || '') }),
    onProfiles: on('profiles'),
    quickResize: (h) => fire('quick_resize', { height: +h || 150 }),
    aiParse: (text) => call('ai_parse', { text: String(text || '') }),
    // 聊天（messages = [{role, content}]）和语音输入（Windows 自带语音识别）
    aiChat: (messages) => call('ai_chat', { messages }),
    voiceStart: (lang) => call('voice_start', { lang: String(lang || 'zh-CN') }),
    voiceStop: () => call('voice_stop'),
    onVoiceText: on('voice:text'),
    onVoiceState: on('voice:state'),
    focusState: (s) => fire('focus_state', { s }),
    // 专注：开始（task 空 = 让宠物挑最该做的、'free' = 自由专注）/ 结束 / 当前状态 / 记录
    focusStart: (task, minutes) => fire('focus_start', { task: task || null, minutes: +minutes || 25 }),
    focusStop: () => fire('focus_stop'),
    focusGet: () => call('focus_get'),
    onFocus: on('focus'),
    focusLogGet: () => call('focus_log_get'),
    focusLogAdd: (entry) => fire('focus_log_add', { entry }),
    onFocusLog: on('focus-log'),
    // 专注块：日历里排好的专注时段
    blocksGet: () => call('blocks_get'),
    blocksAdd: (b) => call('blocks_add', { b }),
    blocksUpdate: (id, patch) => call('blocks_update', { id, patch }),
    blocksDelete: (id) => call('blocks_delete', { id }),
    onBlocks: on('blocks'),
    onWatchFg: on('watch:fg'),
    onWatchKey: on('watch:key'),
    onWatchCursor: on('watch:cursor'),
    onZone: on('zone'),
    breakStart: (info) => call('break_start', { info }),
    onBreakEnd: on('break:end'),
    onBreakInfo: onWithPull('break:info', 'break_info'),
    breakFinish: () => fire('break_finish'),
    breakUnlock: () => fire('break_unlock'),
    breakTest: () => fire('break_test'),
    readTextFile: (p) => call('read_text_file', { p: String(p) }),
  };

  // 宠物窗口：透明区域鼠标穿透时页面收不到 mousemove（Tauri 没有 Electron 的 forward 选项），
  // 由主进程轮询鼠标位置推过来，这里转成 mousemove 事件，pet.js 的悬停 / 穿透判断照常工作
  on('pet:pointer')((p) => {
    if (p && p.leave) document.dispatchEvent(new MouseEvent('mouseleave'));
    else if (p) window.dispatchEvent(new MouseEvent('mousemove', { clientX: p.x, clientY: p.y, screenX: p.sx, screenY: p.sy }));
  });
})();

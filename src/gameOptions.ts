export type Values = Record<string, string>;
export type Profile = { current: boolean; future: boolean; values: Values };
export const groups = ["Графика", "Клавиши", "Мышь", "Звук", "Чат", "Интерфейс", "Доступность", "Прочее"];
type Spec = { group: number; label: string; initial: string; range?: number[]; choices?: Values };
export const settings: Record<string, Spec> = {};
function option(
  group: number,
  key: string,
  label: string,
  value: string | number | boolean,
  control?: number[] | Values,
) {
  settings[key] = {
    group,
    label,
    initial: String(value),
    ...(Array.isArray(control) ? { range: control } : { choices: control }),
  };
}
function flags(group: number, map: Record<string, [string, boolean]>) {
  for (const [k, [label, initial]] of Object.entries(map)) option(group, k, label, initial);
}
const percent = [0, 100, 1, 100];
option(0, "renderDistance", "Дальность прорисовки", 12, [2, 32, 1]);
option(0, "simulationDistance", "Дальность симуляции", 12, [5, 32, 1]);
option(0, "maxFps", "Лимит FPS", 120, [10, 260, 10]);
option(0, "fov", "Поле зрения", 0, [30, 110, 1, 40, 70]);
option(0, "gamma", "Яркость", 0.5, percent);
option(0, "graphicsMode", "Графика до 1.21.11", 1, { "0": "Быстрая", "1": "Детальная", "2": "Великолепная" });
option(0, "graphicsPreset", "Графика с 1.21.11", "fancy", {
  fast: "Быстрая",
  fancy: "Детальная",
  fabulous: "Великолепная",
  custom: "Своя",
});
option(0, "particles", "Частицы", 0, { "0": "Все", "1": "Меньше", "2": "Минимум" });
option(0, "renderClouds", "Облака", "true", { false: "Выкл.", fast: "Быстрые", true: "Детальные" });
option(0, "mipmapLevels", "Уровни MIP-текстур", 4, [0, 4, 1]);
option(0, "biomeBlendRadius", "Смешивание биомов", 2, [0, 7, 1]);
option(0, "entityDistanceScaling", "Дальность сущностей", 1, [50, 500, 25, 100]);
flags(0, {
  fullscreen: ["Полный экран", false],
  enableVsync: ["Вертикальная синхронизация", true],
  entityShadows: ["Тени сущностей", true],
  bobView: ["Покачивание камеры", true],
  ao: ["Плавное освещение", true],
});
const keys: Record<string, [string, string]> = {
  forward: ["Вперёд", "w"],
  left: ["Влево", "a"],
  back: ["Назад", "s"],
  right: ["Вправо", "d"],
  jump: ["Прыжок", "space"],
  sneak: ["Присесть", "left.shift"],
  sprint: ["Бег", "left.control"],
  attack: ["Атака", "mouse.left"],
  use: ["Использовать", "mouse.right"],
  pickItem: ["Выбрать блок", "mouse.middle"],
  inventory: ["Инвентарь", "e"],
  drop: ["Выбросить", "q"],
  swapOffhand: ["Сменить руку", "f"],
  chat: ["Чат", "t"],
  command: ["Команда", "slash"],
  playerlist: ["Список игроков", "tab"],
  togglePerspective: ["Сменить камеру", "f5"],
  screenshot: ["Снимок экрана", "f2"],
  fullscreen: ["Полный экран", "f11"],
  smoothCamera: ["Плавная камера", "unknown"],
  advancements: ["Достижения", "l"],
  socialInteractions: ["Социальные функции", "p"],
  spectatorOutlines: ["Контуры наблюдателя", "unknown"],
  saveToolbarActivator: ["Сохранить панель", "c"],
  loadToolbarActivator: ["Загрузить панель", "x"],
};
for (let n = 1; n <= 9; n++) keys["hotbar." + n] = ["Слот " + n, String(n)];
for (const [id, [label, key]] of Object.entries(keys))
  option(1, "key_key." + id, label, key.startsWith("mouse.") ? "key." + key : "key.keyboard." + key);
flags(1, {
  autoJump: ["Автопрыжок", false],
  toggleCrouch: ["Приседание по нажатию", false],
  toggleSprint: ["Бег по нажатию", false],
});
option(2, "mouseSensitivity", "Чувствительность", 0.5, [0, 200, 1, 200]);
option(2, "mouseWheelSensitivity", "Скорость прокрутки", 1, [0.01, 10, 0.01]);
flags(2, {
  invertYMouse: ["Инверсия по вертикали", false],
  rawMouseInput: ["Прямой ввод", true],
  discrete_mouse_scroll: ["Дискретная прокрутка", false],
  touchscreen: ["Сенсорный экран", false],
});
for (const [k, l] of Object.entries({
  master: "Общая громкость",
  music: "Музыка",
  record: "Проигрыватели и ноты",
  weather: "Погода",
  block: "Блоки",
  hostile: "Враждебные существа",
  neutral: "Дружелюбные существа",
  player: "Игроки",
  ambient: "Окружение",
  voice: "Голос",
}))
  option(3, "soundCategory_" + k, l, 1, percent);
flags(3, { showSubtitles: ["Субтитры", false], directionalAudio: ["Направленный звук", false] });
option(3, "soundDevice", "Устройство вывода", "");
option(4, "chatVisibility", "Видимость", 0, { "0": "Весь чат", "1": "Только команды", "2": "Скрыть" });
flags(4, {
  chatColors: ["Цвета", true],
  chatLinks: ["Ссылки", true],
  chatLinksPrompt: ["Подтверждать переход", true],
  onlyShowSecureChat: ["Только защищённый чат", false],
});
for (const [k, l] of Object.entries({
  chatOpacity: "Непрозрачность",
  chatScale: "Масштаб",
  chatWidth: "Ширина",
  chatHeightFocused: "Высота открытого чата",
  chatHeightUnfocused: "Высота свёрнутого чата",
  chatLineSpacing: "Межстрочный интервал",
  textBackgroundOpacity: "Непрозрачность фона",
}))
  option(
    4,
    k,
    l,
    k === "chatLineSpacing"
      ? 0
      : k === "chatHeightUnfocused"
        ? 0.44366196
        : k === "textBackgroundOpacity"
          ? 0.5
          : 1,
    percent,
  );
option(4, "chatDelay", "Задержка сообщений", 0, [0, 6, 0.1]);
option(5, "guiScale", "Масштаб интерфейса", 0, {
  "0": "Авто",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
});
option(5, "lang", "Язык", "ru_ru");
option(5, "mainHand", "Главная рука", "right", { right: "Правая", left: "Левая" });
option(5, "attackIndicator", "Индикатор атаки", 1, { "0": "Выкл.", "1": "Прицел", "2": "Панель" });
flags(5, {
  forceUnicodeFont: ["Шрифт Unicode", false],
  advancedItemTooltips: ["Расширенные подсказки", false],
  showAutosaveIndicator: ["Индикатор автосохранения", true],
  reducedDebugInfo: ["Сокращённая отладка", false],
});
option(6, "narrator", "Диктор", 0, { "0": "Выкл.", "1": "Всё", "2": "Чат", "3": "Система" });
option(6, "fovEffectScale", "Изменение поля зрения", 1, percent);
option(6, "screenEffectScale", "Эффекты экрана", 1, percent);
option(6, "darknessEffectScale", "Эффект тьмы", 1, percent);
option(6, "damageTiltStrength", "Наклон камеры при уроне", 1, percent);
flags(6, {
  highContrast: ["Высокий контраст", false],
  hideLightningFlashes: ["Скрывать вспышки молний", false],
  hideSplashTexts: ["Скрыть надписи главного меню", false],
  backgroundForChatOnly: ["Фон только для чата", true],
});
for (const [key, label] of Object.entries({
  cape: "Плащ",
  jacket: "Куртка",
  left_sleeve: "Левый рукав",
  right_sleeve: "Правый рукав",
  left_pants_leg: "Левая штанина",
  right_pants_leg: "Правая штанина",
  hat: "Головной убор",
}))
  option(7, "modelPart_" + key, label, true);
flags(7, {
  pauseOnLostFocus: ["Пауза при потере фокуса", true],
  hideServerAddress: ["Скрывать адрес сервера", false],
  allowServerListing: ["Показывать в списке сервера", true],
  syncChunkWrites: ["Синхронная запись чанков", true],
});
option(7, "resourcePacks", "Активные ресурспаки (JSON)", "[]");
option(7, "incompatibleResourcePacks", "Несовместимые ресурспаки (JSON)", "[]");

export function spec(key: string): Spec {
  return Object.hasOwn(settings, key)
    ? settings[key]
    : {
        label: key.replace(/^key_key\./, ""),
        initial: "",
        group: key.startsWith("key_") ? 1 : key.startsWith("soundCategory_") ? 3 : 7,
      };
}
export function keyboard(code: string) {
  const special: Values = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowRight: "right",
    ArrowLeft: "left",
    ControlLeft: "left.control",
    ControlRight: "right.control",
    ShiftLeft: "left.shift",
    ShiftRight: "right.shift",
    AltLeft: "left.alt",
    AltRight: "right.alt",
    MetaLeft: "left.win",
    MetaRight: "right.win",
    Backquote: "grave.accent",
    BracketLeft: "left.bracket",
    BracketRight: "right.bracket",
    Quote: "apostrophe",
    Equal: "equal",
    PageUp: "page.up",
    PageDown: "page.down",
    CapsLock: "caps.lock",
    NumLock: "num.lock",
    ScrollLock: "scroll.lock",
    PrintScreen: "print.screen",
  };
  const key =
    special[code] ??
    code
      .replace(/^(Key|Digit)/, "")
      .replace(/^Numpad/, "keypad.")
      .toLowerCase();
  return "key.keyboard." + key;
}

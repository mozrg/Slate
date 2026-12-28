import { translators, type Translate } from "./translate";
export type Values = Record<string, string>;
export type Profile = { current: boolean; future: boolean; values: Values };

export function gameSettings(tr: Translate) {
  const groups = [tr("Графика"), tr("Клавиши"), tr("Мышь"), tr("Звук"), tr("Чат"), tr("Интерфейс"), tr("Доступность"), tr("Прочее")];
  type Spec = { group: number; label: string; initial: string; range?: number[]; choices?: Values };
  const settings: Record<string, Spec> = {};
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
  option(0, "renderDistance", tr("Дальность прорисовки"), 12, [2, 32, 1]);
  option(0, "simulationDistance", tr("Дальность симуляции"), 12, [5, 32, 1]);
  option(0, "maxFps", tr("Лимит FPS"), 120, [10, 260, 10]);
  option(0, "fov", tr("Поле зрения"), 0, [30, 110, 1, 40, 70]);
  option(0, "gamma", tr("Яркость"), 0.5, percent);
  option(0, "graphicsMode", tr("Графика до 1.21.11"), 1, { "0": tr("Быстрая"), "1": tr("Детальная"), "2": tr("Великолепная") });
  option(0, "graphicsPreset", tr("Графика с 1.21.11"), "fancy", {
    fast: tr("Быстрая"),
    fancy: tr("Детальная"),
    fabulous: tr("Великолепная"),
    custom: tr("Своя"),
  });
  option(0, "particles", tr("Частицы"), 0, { "0": tr("Все"), "1": tr("Меньше"), "2": tr("Минимум") });
  option(0, "renderClouds", tr("Облака"), "true", { false: tr("Выкл."), fast: tr("Быстрые"), true: tr("Детальные") });
  option(0, "mipmapLevels", tr("Уровни MIP-текстур"), 4, [0, 4, 1]);
  option(0, "biomeBlendRadius", tr("Смешивание биомов"), 2, [0, 7, 1]);
  option(0, "entityDistanceScaling", tr("Дальность сущностей"), 1, [50, 500, 25, 100]);
  flags(0, {
    fullscreen: [tr("Полный экран"), false],
    enableVsync: [tr("Вертикальная синхронизация"), true],
    entityShadows: [tr("Тени сущностей"), true],
    bobView: [tr("Покачивание камеры"), true],
    ao: [tr("Плавное освещение"), true],
  });
  const keys: Record<string, [string, string]> = {
    forward: [tr("Вперёд"), "w"],
    left: [tr("Влево"), "a"],
    back: [tr("Назад"), "s"],
    right: [tr("Вправо"), "d"],
    jump: [tr("Прыжок"), "space"],
    sneak: [tr("Присесть"), "left.shift"],
    sprint: [tr("Бег"), "left.control"],
    attack: [tr("Атака"), "mouse.left"],
    use: [tr("Использовать"), "mouse.right"],
    pickItem: [tr("Выбрать блок"), "mouse.middle"],
    inventory: [tr("Инвентарь"), "e"],
    drop: [tr("Выбросить"), "q"],
    swapOffhand: [tr("Сменить руку"), "f"],
    chat: [tr("Чат"), "t"],
    command: [tr("Команда"), "slash"],
    playerlist: [tr("Список игроков"), "tab"],
    togglePerspective: [tr("Сменить камеру"), "f5"],
    screenshot: [tr("Снимок экрана"), "f2"],
    fullscreen: [tr("Полный экран"), "f11"],
    smoothCamera: [tr("Плавная камера"), "unknown"],
    advancements: [tr("Достижения"), "l"],
    socialInteractions: [tr("Социальные функции"), "p"],
    spectatorOutlines: [tr("Контуры наблюдателя"), "unknown"],
    saveToolbarActivator: [tr("Сохранить панель"), "c"],
    loadToolbarActivator: [tr("Загрузить панель"), "x"],
  };
  for (let n = 1; n <= 9; n++) keys["hotbar." + n] = [tr("Слот ") + n, String(n)];
  for (const [id, [label, key]] of Object.entries(keys))
    option(1, "key_key." + id, label, key.startsWith("mouse.") ? "key." + key : "key.keyboard." + key);
  flags(1, {
    autoJump: [tr("Автопрыжок"), false],
    toggleCrouch: [tr("Приседание по нажатию"), false],
    toggleSprint: [tr("Бег по нажатию"), false],
  });
  option(2, "mouseSensitivity", tr("Чувствительность"), 0.5, [0, 200, 1, 200]);
  option(2, "mouseWheelSensitivity", tr("Скорость прокрутки"), 1, [0.01, 10, 0.01]);
  flags(2, {
    invertYMouse: [tr("Инверсия по вертикали"), false],
    rawMouseInput: [tr("Прямой ввод"), true],
    discrete_mouse_scroll: [tr("Дискретная прокрутка"), false],
    touchscreen: [tr("Сенсорный экран"), false],
  });
  for (const [k, l] of Object.entries({
    master: tr("Общая громкость"),
    music: tr("Музыка"),
    record: tr("Проигрыватели и ноты"),
    weather: tr("Погода"),
    block: tr("Блоки"),
    hostile: tr("Враждебные существа"),
    neutral: tr("Дружелюбные существа"),
    player: tr("Игроки"),
    ambient: tr("Окружение"),
    voice: tr("Голос"),
  }))
    option(3, "soundCategory_" + k, l, 1, percent);
  flags(3, { showSubtitles: [tr("Субтитры"), false], directionalAudio: [tr("Направленный звук"), false] });
  option(3, "soundDevice", tr("Устройство вывода"), "");
  option(4, "chatVisibility", tr("Видимость"), 0, { "0": tr("Весь чат"), "1": tr("Только команды"), "2": tr("Скрыть") });
  flags(4, {
    chatColors: [tr("Цвета"), true],
    chatLinks: [tr("Ссылки"), true],
    chatLinksPrompt: [tr("Подтверждать переход"), true],
    onlyShowSecureChat: [tr("Только защищённый чат"), false],
  });
  for (const [k, l] of Object.entries({
    chatOpacity: tr("Непрозрачность"),
    chatScale: tr("Масштаб"),
    chatWidth: tr("Ширина"),
    chatHeightFocused: tr("Высота открытого чата"),
    chatHeightUnfocused: tr("Высота свёрнутого чата"),
    chatLineSpacing: tr("Межстрочный интервал"),
    textBackgroundOpacity: tr("Непрозрачность фона"),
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
  option(4, "chatDelay", tr("Задержка сообщений"), 0, [0, 6, 0.1]);
  option(5, "guiScale", tr("Масштаб интерфейса"), 0, {
    "0": tr("Авто"),
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "6": "6",
  });
  option(5, "lang", tr("Язык"), "ru_ru");
  option(5, "mainHand", tr("Главная рука"), "right", { right: tr("Правая"), left: tr("Левая") });
  option(5, "attackIndicator", tr("Индикатор атаки"), 1, { "0": tr("Выкл."), "1": tr("Прицел"), "2": tr("Панель") });
  flags(5, {
    forceUnicodeFont: [tr("Шрифт Unicode"), false],
    advancedItemTooltips: [tr("Расширенные подсказки"), false],
    showAutosaveIndicator: [tr("Индикатор автосохранения"), true],
    reducedDebugInfo: [tr("Сокращённая отладка"), false],
  });
  option(6, "narrator", tr("Диктор"), 0, { "0": tr("Выкл."), "1": tr("Всё"), "2": tr("Чат"), "3": tr("Система") });
  option(6, "fovEffectScale", tr("Изменение поля зрения"), 1, percent);
  option(6, "screenEffectScale", tr("Эффекты экрана"), 1, percent);
  option(6, "darknessEffectScale", tr("Эффект тьмы"), 1, percent);
  option(6, "damageTiltStrength", tr("Наклон камеры при уроне"), 1, percent);
  flags(6, {
    highContrast: [tr("Высокий контраст"), false],
    hideLightningFlashes: [tr("Скрывать вспышки молний"), false],
    hideSplashTexts: [tr("Скрыть надписи главного меню"), false],
    backgroundForChatOnly: [tr("Фон только для чата"), true],
  });
  for (const [key, label] of Object.entries({
    cape: tr("Плащ"),
    jacket: tr("Куртка"),
    left_sleeve: tr("Левый рукав"),
    right_sleeve: tr("Правый рукав"),
    left_pants_leg: tr("Левая штанина"),
    right_pants_leg: tr("Правая штанина"),
    hat: tr("Головной убор"),
  }))
    option(7, "modelPart_" + key, label, true);
  flags(7, {
    pauseOnLostFocus: [tr("Пауза при потере фокуса"), true],
    hideServerAddress: [tr("Скрывать адрес сервера"), false],
    allowServerListing: [tr("Показывать в списке сервера"), true],
    syncChunkWrites: [tr("Синхронная запись чанков"), true],
  });
  option(7, "resourcePacks", tr("Активные ресурспаки (JSON)"), "[]");
  option(7, "incompatibleResourcePacks", tr("Несовместимые ресурспаки (JSON)"), "[]");

  function spec(key: string): Spec {
    return Object.hasOwn(settings, key)
      ? settings[key]
      : {
          label: key.replace(/^key_key\./, ""),
          initial: "",
          group: key.startsWith("key_") ? 1 : key.startsWith("soundCategory_") ? 3 : 7,
        };
  }
  return { groups, settings, spec };
}

export const { groups, settings, spec } = gameSettings(translators.ru);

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

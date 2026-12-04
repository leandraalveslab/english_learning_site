"use strict";

(() => {
  const byId = (name) => document.getElementById("vocab-" + name);
  const storageKey = "ingles-em-10:vocabulary:v1";
  const dailyCount = 5;
  const reviewIntervals = [2, 4, 7, 14, 30];
  const dateLabel = new Intl.DateTimeFormat("pt-BR", {weekday: "long", day: "numeric", month: "long"});
  const reviewDate = new Intl.DateTimeFormat("pt-BR", {day: "numeric", month: "long"});
  const words = new Map(studyWords.map((entry) => [entry[0], entry]));
  const order = [...words.keys()];
  let seed = 87231;
  for (let index = order.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const other = seed % (index + 1);
    [order[index], order[other]] = [order[other], order[index]];
  }

  let state = {days: {}, reviews: {}};
  let mode = "daily";
  let selectedDayLabel = "";
  let dayWords = [];
  let queue = [];
  let index = 0;
  let revealed = false;
  let finished = false;
  let storageBlocked = false;

  function readState() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) state = JSON.parse(saved);
    } catch {
      storageBlocked = true;
    }
    return state;
  }

  function saveState() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      storageBlocked = false;
    } catch {
      storageBlocked = true;
    }
  }

  function localKey(date) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function dateFromKey(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function getDailyWords(key) {
    const days = readState().days;
    const saved = days[key];
    if (saved?.length === dailyCount && saved.every((word) => words.has(word))) return saved;

    const dayNumber = Date.parse(key + "T00:00:00Z") / 86400000;
    const offset = (dayNumber * dailyCount % order.length + order.length) % order.length;
    const selected = Array.from({length: dailyCount}, (_, position) => order[(offset + position) % order.length]);
    days[key] = selected;
    saveState();
    return selected;
  }

  function dueWords() {
    const today = localKey(new Date());
    return Object.entries(readState().reviews)
      .filter(([word, review]) => words.has(word) && review.due <= today)
      .sort(([, first], [, second]) => first.due.localeCompare(second.due))
      .map(([word]) => word);
  }

  function translationNote(meaning, translation) {
    const note = document.createElement("details");
    note.className = "translation-note";
    const label = document.createElement("summary");
    label.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><span class="translation-show">Mostrar tradução</span><span class="translation-hide">Ocultar tradução</span>';
    const definition = document.createElement("p");
    definition.className = "translation-meaning";
    definition.textContent = meaning;
    const sentence = document.createElement("p");
    sentence.textContent = translation;
    note.append(label, definition, sentence);
    return note;
  }

  function makeList() {
    const items = dayWords.map((key) => {
      const [word, meaning, example, translation] = words.get(key);
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.lang = "en";
      title.textContent = word;
      const sample = document.createElement("p");
      sample.lang = "en";
      sample.textContent = example;
      row.append(title, sample, translationNote(meaning, translation));
      return row;
    });
    byId("words").replaceChildren(...items);
  }

  function render() {
    const due = dueWords().length;
    byId("date").textContent = mode === "daily" ? selectedDayLabel : "Revisão de hoje";
    byId("due").textContent = due ? "(" + due + ")" : "";
    byId("daily").setAttribute("aria-pressed", String(mode === "daily"));
    byId("review").setAttribute("aria-pressed", String(mode === "review"));
    byId("list").hidden = mode === "review";
    const active = queue.length > 0 && !finished;
    byId("practice").hidden = !active;
    byId("empty").hidden = active;
    if (!active) {
      byId("empty-title").textContent = finished ? "Treino concluído" : "Revisão em dia";
      byId("empty-text").textContent = finished
        ? "Toque em Palavras do dia ou Revisar para continuar."
        : "Pratique os cartões do dia e marque as respostas para trazer essas palavras de volta.";
      return;
    }

    const [word, meaning, example, translation] = words.get(queue[index]);
    byId("position").textContent = "Cartão " + (index + 1) + " de " + queue.length;
    byId("word").textContent = word;
    byId("meaning").textContent = meaning;
    byId("example").textContent = example;
    byId("translation").textContent = translation;
    const tip = pronunciationTips.get(word) ?? [
      "Ouça a palavra devagar e repita. Depois, ouça a frase e repita no mesmo ritmo.",
      "Listen slowly and repeat the word. Then listen to the sentence and copy its rhythm."
    ];
    byId("tip-pt").textContent = tip[0];
    byId("tip-en").textContent = tip[1];
    byId("dictionary").href = "https://en.wiktionary.org/wiki/" + encodeURIComponent(word.replaceAll(" ", "_")) + "#English";
    byId("hear-word").disabled = !englishSpeech.supported;
    byId("hear-example").disabled = !englishSpeech.supported;
    byId("answer").hidden = !revealed;
    byId("ratings").hidden = !revealed;
    byId("reveal").hidden = revealed;
    byId("reveal").setAttribute("aria-expanded", String(revealed));
    byId("prev").disabled = index === 0;
    byId("next").disabled = index === queue.length - 1;
  }

  function setMode(nextMode) {
    englishSpeech.stop();
    byId("audio-status").textContent = "";
    byId("answer").querySelector("details").open = false;
    mode = nextMode;
    queue = mode === "daily" ? dayWords : dueWords();
    index = 0;
    revealed = false;
    finished = false;
    byId("feedback").textContent = "";
    render();
  }

  function moveCard(amount) {
    englishSpeech.stop();
    byId("audio-status").textContent = "";
    byId("answer").querySelector("details").open = false;
    index += amount;
    revealed = false;
    byId("feedback").textContent = "";
    render();
    byId("reveal").focus();
  }

  function rateCard(known) {
    englishSpeech.stop();
    byId("audio-status").textContent = "";
    byId("answer").querySelector("details").open = false;
    const word = queue[index];
    const reviews = readState().reviews;
    const now = new Date();
    const today = localKey(now);
    const previous = reviews[word];
    const baseStage = (previous?.reviewedOn === today ? previous.baseStage : previous?.stage) ?? 0;
    const stage = known ? Math.min(baseStage + 1, reviewIntervals.length) : 0;
    now.setDate(now.getDate() + (known ? reviewIntervals[stage - 1] : 1));
    reviews[word] = {stage, baseStage, reviewedOn: today, due: localKey(now)};
    saveState();
    document.dispatchEvent(new CustomEvent("word-practice", {detail: {word: word, result: known, source: "flashcard"}}));

    if (index + 1 === queue.length) finished = true;
    else index++;
    revealed = false;
    render();
    byId("feedback").textContent = storageBlocked
      ? "Este navegador bloqueou o salvamento da revisão."
      : word + " · Próxima revisão " + (known ? "em " + reviewDate.format(now) : "amanhã") + ".";
    byId(finished ? "empty-title" : "reveal").focus();
  }

  document.addEventListener("study-date-change", ({detail: key}) => {
    dayWords = getDailyWords(key);
    selectedDayLabel = dateLabel.format(dateFromKey(key));
    byId("list").open = false;
    makeList();
    setMode("daily");
    document.dispatchEvent(new CustomEvent("study-vocabulary-change", {
      detail: {day: key, entries: dayWords.map((word) => words.get(word))}
    }));
  });
  byId("daily").addEventListener("click", () => setMode("daily"));
  byId("review").addEventListener("click", () => setMode("review"));
  byId("reveal").addEventListener("click", () => {
    revealed = true;
    document.dispatchEvent(new CustomEvent("word-practice", {detail: {word: queue[index], result: null, source: "flashcard"}}));
    render();
    byId("again").focus();
  });
  byId("prev").addEventListener("click", () => moveCard(-1));
  byId("next").addEventListener("click", () => moveCard(1));
  byId("hear-word").addEventListener("click", () => englishSpeech.play(queue[index], byId("audio-status")));
  byId("hear-example").addEventListener("click", () => englishSpeech.play(words.get(queue[index])[2], byId("audio-status")));
  byId("again").addEventListener("click", () => rateCard(false));
  byId("know").addEventListener("click", () => rateCard(true));
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey) render();
  });
})();

"use strict";

const $ = (id) => document.getElementById(id);
const pageSize = 6;
let offset = 0;
let activeRequest;
let debounce;
let requestNumber = 0;

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes.toLocaleString("ru-RU")} Б`;
  const unit = bytes < 1024 ** 2 ? "КБ" : "МБ";
  const size = bytes / (unit === "КБ" ? 1024 : 1024 ** 2);
  return `${size.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} ${unit}`;
}

function showState(title, message, retry = false) {
  const state = $("state");
  state.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = message;
  state.append(heading, body);
  if (retry) {
    const button = document.createElement("button");
    button.textContent = "Попробовать снова";
    button.addEventListener("click", () => load());
    state.append(button);
  }
  state.hidden = false;
}

function renderReport(report) {
  const fragment = $("report-template").content.cloneNode(true);
  fragment.querySelector("h3").textContent = report.title;
  fragment.querySelector(".filename").textContent = report.filename;
  const meta = fragment.querySelector(".report-meta");
  const size = document.createElement("span");
  size.textContent = formatSize(report.size_bytes);
  size.title = `${report.size_bytes.toLocaleString("ru-RU")} байт`;
  meta.append(size);
  if (report.published_at) {
    const date = document.createElement("span");
    const [year, month, day] = report.published_at.split("-");
    date.textContent = `${day}.${month}.${year}`;
    meta.append(date);
  }
  if (report.category) {
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = report.category;
    fragment.querySelector(".report-tags").append(tag);
  }
  if (report.description) {
    const description = fragment.querySelector(".description");
    description.textContent = report.description;
    description.hidden = false;
  }
  const view = fragment.querySelector(".view-link");
  view.href = report.view_url;
  view.setAttribute("aria-label", `Открыть: ${report.title}`);
  const download = fragment.querySelector(".download-link");
  download.href = report.download_url;
  download.setAttribute("download", report.filename);
  download.setAttribute("aria-label", `Скачать: ${report.title}`);
  return fragment;
}

async function load() {
  activeRequest?.abort();
  activeRequest = new AbortController();
  const signal = activeRequest.signal;
  const sequence = ++requestNumber;
  $("reports").replaceChildren();
  $("reports").setAttribute("aria-busy", "true");
  $("pagination").hidden = true;
  $("total-badge").textContent = "—";
  $("results-info").textContent = "Загружаем каталог…";
  showState("Загружаем исследования", "Получаем список документов из API.");
  const query = $("search").value.trim();
  const category = $("category").value;
  const params = new URLSearchParams({ q: query, limit: pageSize, offset });
  if (category) params.set("category", category);
  try {
    const [response, categoriesResponse] = await Promise.all([
      fetch(`/api/v1/reports?${params}`, { signal }),
      fetch("/api/v1/categories", { signal }),
    ]);
    if (!response.ok || !categoriesResponse.ok) throw new Error("API недоступно");
    const data = await response.json();
    const categories = await categoriesResponse.json();
    if (sequence !== requestNumber) return;
    const select = $("category");
    select.replaceChildren(new Option("Все категории", ""));
    categories.forEach((value) => select.add(new Option(value, value)));
    select.value = category;
    $("category-field").hidden = categories.length === 0;
    if (data.total > 0 && data.items.length === 0 && offset > 0) {
      offset = 0;
      return load();
    }
    $("total-badge").textContent = data.total;
    $("results-info").textContent = data.total
      ? `Показаны ${offset + 1}–${offset + data.items.length} из ${data.total}`
      : "Документов: 0";
    if (data.items.length) {
      $("state").hidden = true;
      const fragment = document.createDocumentFragment();
      data.items.forEach((report) => fragment.append(renderReport(report)));
      $("reports").append(fragment);
    } else if (query || category) {
      showState("Ничего не найдено", "Измените поисковый запрос или выберите другую категорию.");
    } else {
      showState("Каталог пока пуст", "Добавьте PDF в папку PDF_SOURCE_DIR и перезапустите сервер.");
    }
    $("page-info").textContent = `Страница ${Math.floor(offset / pageSize) + 1} из ${Math.ceil(data.total / pageSize)}`;
    $("previous").disabled = offset === 0;
    $("next").disabled = offset + pageSize >= data.total;
    $("pagination").hidden = data.total <= pageSize;
  } catch (error) {
    if (error.name === "AbortError" || sequence !== requestNumber) return;
    $("results-info").textContent = "Не удалось получить каталог";
    showState("Источник временно недоступен", "Проверьте, что локальный сервер запущен, и повторите запрос.", true);
  } finally {
    if (sequence === requestNumber) $("reports").setAttribute("aria-busy", "false");
  }
}

$("filters").addEventListener("submit", (event) => {
  event.preventDefault();
  clearTimeout(debounce);
  offset = 0;
  load();
});
$("search").addEventListener("input", () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => { offset = 0; load(); }, 250);
});
$("category").addEventListener("change", () => { clearTimeout(debounce); offset = 0; load(); });
$("previous").addEventListener("click", () => { offset = Math.max(0, offset - pageSize); load(); });
$("next").addEventListener("click", () => { offset += pageSize; load(); });
load();

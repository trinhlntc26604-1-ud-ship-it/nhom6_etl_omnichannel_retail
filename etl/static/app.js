"use strict";
const $ = id => document.getElementById(id);
const STATUS = { ok: "Sạch", fixed: "Đã sửa", duplicate: "Trùng", rejected: "Loại" };
const ACTIONS = { FIXED: ["fixed", "Đã sửa"], DEDUPLICATED: ["duplicate", "Trùng"], REJECTED: ["rejected", "Loại"] };
const RUN_STATUS = { SUCCESS: ["ok", "Thành công"], FAILED: ["rejected", "Thất bại"], RUNNING: ["duplicate", "Đang chạy"] };
const ERRORS = { TRUNG_DONG: "Trùng dòng", THIEU_GIA: "Thiếu giá", SKU_SAI_DINH_DANG: "SKU sai định dạng", NGAY_SAI: "Ngày sai", SO_LUONG_AM: "Số lượng âm", DONG_HONG: "Dòng hỏng", DU_LIEU_SAI: "Dữ liệu lạ" };
const STATS = [["revenue", "Doanh thu (triệu)", 1e6], ["profit", "Lãi (triệu)", 1e6], ["orders", "Đơn hoàn thành", 1], ["lines", "Dòng trong kho", 1], ["errors", "Lỗi đã xử lý", 1]];
// Quy tắc từng bước: [tên, tóm tắt, mô tả, ví dụ, loại lỗi bắt được]
const RULES = {
  extract: [
    ["Nhận định dạng", "Theo nội dung file", "Đọc phần đầu và cấu trúc của file để biết là Excel, CSV, TXT, JSON hay XML. Tên và đuôi file không ảnh hưởng.", "abc.txt có nội dung XML → đọc như XML"],
    ["Nhận nguồn", "Theo tên cột và thẻ", "Mỗi nguồn có bộ cột riêng. Không khớp nguồn nào thì từ chối cả file và báo các cột đọc được.", "Có Order ID, Seller SKU → TikTok Shop"],
    ["Đổi tên trường", "Về một bộ tên chung", "Mỗi kênh gọi một tên, đổi hết về tên chung để các bước sau xử lý như nhau. Xem tab Đổi tên cột.", "Mã đơn hàng, INV, SHDon → order_id"],
    ["Tách từng mã hàng", "Một dòng cho một mã hàng", "Đơn có nhiều mã hàng thì thành nhiều dòng cùng mã đơn.", "Hóa đơn B2B có 5 mặt hàng → 5 dòng"],
    ["Bỏ dòng hệ thống", "Log mở ca không phải giao dịch", "Dòng SYSTEM trong log máy POS được bỏ qua, không tính là lỗi.", "POS-01 SYSTEM | Mo ca ban hang → bỏ qua"],
    ["Giữ nguyên giá trị", "Chưa sửa gì ở bước này", "Giá trị sai vẫn được giữ như trong file, để bước Transform kiểm tra và ghi lại được giá trị gốc.", "' wdr-003 ' → vẫn là ' wdr-003 '"],
  ],
  transform: [
    ["Dòng hỏng", "Loại", "Dòng log bị cụt, không đủ mã đơn và mã hàng nên không khôi phục được.", "ERROR POS-01 SALE | INV=HD?? | SKU= → loại", "DONG_HONG"],
    ["Ngày", "Đổi về một kiểu, ngày không có thật thì loại", "Mỗi kênh được khai báo sẵn kiểu ngày, không để máy đoán, vì 01/09 dễ bị hiểu nhầm thành 9 tháng 1. Ngày sai không đoán được ngày đúng nên phải loại.", "20/11/2026 → 2026-11-20\n31/09/2026 → loại", "NGAY_SAI"],
    ["Số lượng", "Phải lớn hơn 0, không thì loại", "Ở shop này số lượng âm là nhập sai. Hàng trả lại được ghi bằng trạng thái, không ghi bằng số âm.", "-1 → loại", "SO_LUONG_AM"],
    ["Mã hàng (SKU)", "Viết hoa, bỏ khoảng trắng", "Cần khớp đúng danh mục sản phẩm, nếu không cùng một món sẽ bị tính thành hai.", "' wdr-003 ' → WDR-003", "SKU_SAI_DINH_DANG"],
    ["Trạng thái", "Đổi về 4 trạng thái chung", "Gồm COMPLETED, CANCELLED, RETURNED, SHIPPING. Doanh thu chỉ tính đơn COMPLETED.", "Hoàn thành, approved, Đã giao → COMPLETED"],
    ["Đơn giá thiếu", "Điền từ danh mục sản phẩm", "Lấy giá bán niêm yết; đơn B2B lấy giá sỉ. Dòng được đánh dấu price_imputed để biết giá là do ETL điền.", "trống → 247000", "THIEU_GIA"],
    ["Tiền", "Đổi về số nguyên đồng", "Bỏ dấu ngăn cách hàng nghìn và chữ đ. Phí, giảm giá bỏ trống thì tính là 0.", "230.000đ và 230,000 → 230000"],
    ["Dữ liệu lạ", "Loại", "SKU, kênh, trạng thái không có trong danh mục, thiếu mã đơn, hoặc số không đọc được.", "kênh Lazada → loại", "DU_LIEU_SAI"],
    ["Dòng trùng", "Giữ dòng đầu tiên", "Trùng khi cùng kênh, mã đơn và mã hàng. Phiếu nhập, quảng cáo, chi phí có khóa riêng.", "2 dòng giống nhau → 1 dòng", "TRUNG_DONG"],
  ],
  load: [
    ["Thêm hoặc cập nhật", "Không bao giờ nhân đôi", "Dòng có khóa đã nằm trong kho thì cập nhật, chưa có thì thêm. Nhờ vậy nạp lại cùng một file vẫn ra số cũ.", "Khóa đơn hàng: kênh + mã đơn + mã hàng"],
    ["Trạng thái đơn", "Kết quả cuối thắng đang giao", "Đơn đang giao được cập nhật khi có kết quả. File cũ nạp sau không kéo đơn đã xong về đang giao.", "SHIPPING → COMPLETED: được\nCOMPLETED → SHIPPING: giữ COMPLETED"],
    ["Một file là một khối", "Ghi hết hoặc không ghi gì", "Lỗi giữa chừng thì hủy toàn bộ file đó, kho không bị dở dang.", "Lỗi ở dòng 300/500 → không ghi dòng nào"],
    ["Đúng danh mục", "Sản phẩm, kênh, ngày phải có trước", "Kho từ chối đơn có mã hàng hoặc kênh không tồn tại. Ngày mới được tự thêm vào bảng lịch.", "Khóa ngoại tới dim_product, dim_channel, dim_date"],
    ["Lần lượt từng file", "Không ghi chồng lên nhau", "Tải file và API có thể chạy cùng lúc, nên mỗi file phải xếp hàng chờ tới lượt.", "File và API cùng tới → nạp lần lượt"],
    ["Ghi nhật ký", "Mọi lần nạp, mọi lỗi", "Lưu số dòng đọc, nạp, sửa, loại và giá trị gốc của từng lỗi để kiểm tra lại.", "Bảng etl_runs và etl_errors"],
  ],
};
const FIELD_NAMES = [
  ["", "TikTok Shop", "Shopee", "Cửa hàng", "Affiliate", "B2B", "Tên chung"],
  ["Mã đơn", "Order ID", "Mã đơn hàng", "INV", "order_id", "SHDon", "order_id"],
  ["Ngày", "Created Time", "Ngày đặt hàng", "[ ]", "created_at", "NLap", "order_datetime"],
  ["Mã hàng", "Seller SKU", "SKU phân loại hàng", "SKU", "item.sku", "MHHDVu", "sku"],
  ["Số lượng", "Quantity", "Số lượng", "QTY", "item.quantity", "SLuong", "quantity"],
  ["Đơn giá", "SKU Unit Original Price", "Giá gốc", "PRICE", "item.unit_price", "DGia", "unit_price"],
  ["Trạng thái", "Order Status", "Trạng thái đơn hàng", "", "status", "TThai", "status"],
];
const TABLES = ["fact_orders", "fact_cogs", "fact_ads", "fact_fixed_cost", "fact_competitor_price", "dim_product", "dim_channel", "dim_date", "dim_partner"];
const VIEWS = { v_pnl_channel: "Lãi lỗ theo kênh", v_pnl_monthly: "Theo tháng", v_sales_daily: "Theo ngày", v_product_sales: "Sản phẩm", v_ads_performance: "Quảng cáo", v_price_comparison: "Giá đối thủ", v_partner_sales: "Đối tác" };

let state, playing = false, lastPlayed = 0, openName, files = [];
const view = { recentId: null, filter: "all", tab: {} };

// ---------- Tiện ích ----------
// Nội dung lấy từ file luôn đi qua append/textContent, không ghép vào HTML
function el(tag, props = {}, ...children) {
  const { aria, ...rest } = props, node = Object.assign(document.createElement(tag), rest);
  Object.entries(aria || {}).forEach(([k, v]) => node.setAttribute("aria-" + k, v));
  node.append(...children.flat().filter(c => c != null && c !== false));
  return node;
}
const format = (value, digits = 0) => Number(value).toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const tag = ([className, text]) => el("span", { className: "tag " + className, textContent: text });
const cell = value => value instanceof Node ? el("td", {}, value) : el("td", { textContent: value === true ? "có" : value === false ? "không" : value ?? "" });
const head = names => el("thead", {}, el("tr", {}, names.map(h => el("th", { textContent: h }))));
const tableOf = (header, rows) => el("div", { className: "scroll" }, el("table", {}, head(header), el("tbody", {}, rows.map(r => el("tr", {}, r.map(cell))))));
const empty = (text = "Chưa có dữ liệu") => el("p", { className: "muted", textContent: text });
const failure = error => el("div", { className: "message", textContent: error.message || error });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const choices = (options, current, choose) => options.map(([key, label]) => el("button", { textContent: label, aria: { pressed: key === current }, onclick: () => choose(key) }));

async function api(path, options = {}) {
  let response;
  if (options.json) options = { ...options, body: JSON.stringify(options.json), headers: { "Content-Type": "application/json" } };
  try { response = await fetch(path, { ...options, headers: { ...options.headers, "X-ETL": "1" } }); }
  catch { throw new Error("Không kết nối được máy chủ ETL"); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Máy chủ báo lỗi ${response.status}`);
  return body;
}

// ---------- Sơ đồ ----------
async function refresh() {
  state = await api("/api/status");
  $("stats").replaceChildren(...STATS.map(([key, label, unit]) => el("div", { className: "stat" }, el("b", { textContent: format(state.stats[key] / unit, unit > 1 ? 1 : 0) }), el("span", { textContent: label }))));
  const on = state.connectors.filter(c => c.enabled).length;
  $("live").textContent = on ? `● ${on} đang chạy` : "";
  if (openName === "api") drawConnectors();
  const fresh = state.recent.filter(r => r.id > lastPlayed);
  if (fresh.length && !playing) play(fresh);
}

// Cho dữ liệu chạy qua từng mũi tên, kèm số dòng còn lại sau mỗi bước
async function play(items) {
  playing = true;
  lastPlayed = items[0].id;
  const sum = key => items.reduce((n, r) => n + r[key], 0), read = sum("read"), clean = sum("clean");
  const names = [...new Set(items.map(r => r.source))].join(", ");
  $("caption").textContent = `${names}: đọc ${format(read)}, sạch ${format(clean)}, thêm mới ${format(sum("inserted"))}`;
  const labels = ["", read, clean, clean, ""], nodes = ["extract", "transform", "load", "warehouse", "bi"];
  document.querySelectorAll(".link span").forEach(s => s.textContent = "");
  for (let i = 0; i < 5; i++) {
    const link = document.querySelector(`[data-link="${i}"]`), node = document.querySelector(`.node[data-open="${nodes[i]}"]`);
    const paths = [...link.querySelectorAll("path")].filter(p => !p.dataset.via || items.some(r => r.via === p.dataset.via));
    paths.forEach(p => p.classList.add("flowing"));
    link.querySelector("span").textContent = labels[i] === "" ? "" : `${format(labels[i])} dòng`;
    await sleep(600);
    paths.forEach(p => p.classList.remove("flowing"));
    node.classList.add("active");
    setTimeout(() => node.classList.remove("active"), 700);
  }
  playing = false;
}

// ---------- Popup: tải file ----------
function uploadView() {
  const input = el("input", { type: "file", multiple: true, id: "file", onchange: () => addFiles(input.files) });
  const icon = document.querySelector('[data-open="upload"] svg').cloneNode(true);
  const drop = el("label", { className: "drop" }, input, icon, el("strong", { textContent: "Kéo thả hoặc chọn file" }), el("span", { className: "muted", textContent: "Excel, CSV, TXT, JSON, XML. Tự nhận nguồn." }));
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); addFiles(e.dataTransfer.files); };
  const ready = files.filter(f => f.info).length, checking = files.some(f => !f.info && !f.error);
  return [drop, el("ul", { className: "list", id: "files" }, files.map(f => el("li", {},
    el("div", { className: "grow" }, el("div", { textContent: f.file.name }),
      el("div", { className: f.error ? "error" : "", textContent: f.error || (f.info ? `${format(f.info.read)} dòng, ${format(f.info.clean)} sạch, ${format(f.info.fixed + f.info.duplicated + f.info.rejected)} lỗi` : "Đang đọc...") })),
    f.info && tag(["ok", `${f.info.source} · ${f.info.format}`]),
    el("button", { className: "plain", textContent: "✕", aria: { label: "Bỏ file " + f.file.name }, onclick: () => { files = files.filter(x => x !== f); draw(); } })))),
  files.length > 0 && el("button", { className: "primary", id: "run", textContent: `Nạp ${ready} file vào kho`, disabled: !ready || checking, onclick: loadFiles })];
}

function send(file, mode) {
  const form = new FormData();
  form.append("file", file);
  form.append("mode", mode);
  return api("/api/upload", { method: "POST", body: form });
}

async function addFiles(list) {
  const added = [...list].map(file => ({ file }));
  files = [...files, ...added];
  draw();
  for (const f of added) {
    try { f.info = await send(f.file, "preview"); } catch (error) { f.error = error.message; }
    if (openName === "upload") draw();
  }
}

async function loadFiles() {
  $("run").disabled = true;
  $("run").textContent = "Đang nạp...";
  // Danh mục sản phẩm phải vào trước đơn hàng
  const rank = f => ({ dim_product: 0, fact_orders: 2 })[f.info.table] ?? 1;
  const queue = files.filter(f => f.info).sort((a, b) => rank(a) - rank(b));
  playing = true;  // chờ nạp hết rồi mới cho sơ đồ chạy một lượt
  for (const f of queue) {
    try { await send(f.file, "load"); f.done = true; } catch (error) { f.info = null; f.error = error.message; }
  }
  playing = false;
  files = files.filter(f => !f.done);
  view.recentId = null;
  files.length ? draw() : $("dialog").close();
  await refresh().catch(() => {});
}

// ---------- Popup: kết nối API ----------
// Mô tả dữ liệu mà từng nguồn gửi về
const SOURCE_SHAPES = {
  affiliate_orders: "Danh sách orders, mỗi phần tử là một đơn: order_id, item.sku, commission",
  shopee_orders: "Bảng có dòng tiêu đề tiếng Việt, mỗi dòng một mã hàng: Mã đơn hàng, Số lượng",
  pos_log: "Log máy bán hàng, mỗi dòng một giao dịch: [giờ] SALE | INV | SKU | QTY | PRICE",
  tiktok_orders: "Bảng có dòng tiêu đề tiếng Anh, mỗi dòng một mã hàng: Order ID, Seller SKU",
  b2b_orders: "Hóa đơn điện tử, mỗi hóa đơn có nhiều mặt hàng: SHDon, MHHDVu, SLuong",
  nhap_hang: "Phiếu nhập hàng, mỗi dòng một mã hàng", ads_cost: "Tiền quảng cáo theo ngày và kênh",
  fixed_cost: "Chi phí cố định theo tháng và kênh", san_pham_goc: "Danh mục sản phẩm, mỗi dòng một SKU", gia_doi_thu: "Giá đối thủ theo nhóm hàng",
};
function apiView() {
  const message = el("div"), field = (name, label, props = {}) => el("label", { className: props.wide ? "wide" : "" }, label, el("input", { name, autocomplete: "off", ...props }));
  const submit = el("button", { className: "primary", textContent: "Kết nối" });
  const form = el("form", { hidden: true }, field("name", "Tên", { required: true, maxLength: 80 }), field("interval", "Lấy dữ liệu mỗi (giây)", { type: "number", min: 5, max: 86400, value: 10 }),
    field("url", "Địa chỉ API ({since} = lần lấy trước)", { required: true, placeholder: "https://api.example.com/orders?since={since}", wide: true }),
    field("api_key", "API key (nếu có)", { type: "password", autocomplete: "new-password", wide: true }), el("p", { className: "wide muted hint", textContent: "Nhận JSON, CSV, TXT, XML, Excel. Định dạng được tự nhận khi kết nối." }), el("div", { className: "wide" }, submit));
  form.onsubmit = async e => {
    e.preventDefault();
    submit.disabled = true;
    message.replaceChildren();
    try {
      await api("/api/connectors", { method: "POST", json: Object.fromEntries(new FormData(form)) });
      form.reset();
      form.hidden = true;
      add.hidden = false;
      await refresh();
    } catch (error) { message.replaceChildren(failure(error)); }
    submit.disabled = false;
  };
  const add = el("button", { id: "addApi", textContent: "+ Thêm API", onclick: () => { form.hidden = false; add.hidden = true; form.elements.name.focus(); } });
  const restore = el("button", { id: "restoreApi", hidden: true, textContent: "Thêm lại API giả lập", onclick: async () => {
    restore.disabled = true;
    try { await api("/api/connectors/defaults", { method: "POST" }); await refresh(); } catch (error) { message.replaceChildren(failure(error)); }
    restore.disabled = false;
  } });
  setTimeout(drawConnectors);
  return [el("ul", { className: "list", id: "connectors", style: "margin-top:0" }), el("div", { className: "bar", style: "margin:0" }, add, restore), form, message];
}

// Vẽ riêng danh sách để không làm mất chữ đang gõ trong form
function drawConnectors() {
  const change = async (c, options) => {
    try { await api(`/api/connectors/${c.id}`, options); await refresh(); } catch (error) { alert(error.message); }
  };
  if (!$("connectors") || $("connectors").contains(document.activeElement) && document.activeElement.matches(":active")) return;
  $("restoreApi").hidden = !state.missing_defaults;
  $("connectors").replaceChildren(...state.connectors.map(c => el("li", {},
    el("input", { type: "checkbox", className: "switch", checked: Boolean(c.enabled), aria: { label: "Bật " + c.name }, onchange: e => change(c, { method: "PATCH", json: { enabled: e.target.checked } }) }),
    el("span", { className: "format " + (c.data_format || "").toLowerCase(), textContent: c.data_format || "?", title: c.data_format ? `${c.source}: API trả về ${c.data_format}` : "Biết định dạng sau lần gọi đầu" }),
    el("div", { className: "grow" }, el("div", { textContent: c.name, title: c.url }),
      SOURCE_SHAPES[c.source_key] && el("div", { textContent: SOURCE_SHAPES[c.source_key] }),
      el("div", { className: c.enabled && c.last_ok === 0 ? "error" : "", textContent: !c.enabled ? "Đang tắt" : c.last_run ? `${c.last_run}: ${c.last_message}` : "Đang kết nối..." })),
    el("span", { className: "muted", textContent: `${c.interval_seconds} giây` }),
    el("button", { className: "plain", textContent: "✕", aria: { label: "Xóa " + c.name }, onclick: () => confirm(`Xóa kết nối ${c.name}?`) && change(c, { method: "DELETE" }) }))),
    ...(state.connectors.length ? [] : [empty("Chưa có kết nối nào")]));
}

// ---------- Popup: từng bước ----------
const currentRun = () => state.recent.find(r => r.id === view.recentId) || state.recent[0];
function runPicker() {
  if (state.recent.length < 2) return null;
  const select = el("select", { aria: { label: "Chọn lần chạy" }, onchange: () => { view.recentId = Number(select.value); view.filter = "all"; draw(); } },
    state.recent.map(r => el("option", { value: r.id, textContent: `${r.time} ${r.source}: ${r.name}`, selected: r === currentRun() })));
  return select;
}
function tabs(name, options) {
  const current = view.tab[name] || options[0][0];
  return [current, choices(options, current, key => { view.tab[name] = key; draw(); })];
}
const NO_RUN = "Chưa có dữ liệu. Hãy tải file hoặc bật kết nối API.";

function rulesList(step) {
  return el("div", { className: "rules" }, RULES[step].map(([name, summary, text, example, error]) => el("details", {},
    el("summary", {}, el("strong", { textContent: name }), el("span", { textContent: summary }), error && el("em", { textContent: `đã bắt ${format(state.errors[error] || 0)}` })),
    el("p", { textContent: text }), el("code", { textContent: example }))));
}

async function extractView() {
  const [tab, buttons] = tabs("extract", [["rules", "Quy tắc"], ["raw", "Dữ liệu gốc"], ["map", "Đổi tên cột"]]), run = currentRun();
  if (tab === "rules") return [el("div", { className: "bar" }, buttons), rulesList("extract")];
  if (tab === "map") return [el("div", { className: "bar" }, buttons), tableOf(FIELD_NAMES[0], FIELD_NAMES.slice(1))];
  const bar = el("div", { className: "bar" }, buttons, runPicker());
  if (!run) return [bar, empty(NO_RUN)];
  const rows = (await api(`/api/recent/${run.id}`)).slice(0, 100), keys = [...new Set(rows.flatMap(r => Object.keys(r.raw)))];
  return [bar, tableOf(["Dòng", ...keys], rows.map(r => [r.number, ...keys.map(k => r.raw[k])]))];
}

async function transformView() {
  const [tab, buttons] = tabs("transform", [["rules", "Quy tắc"], ["result", "Kết quả"]]), run = currentRun();
  if (tab === "rules") return [el("div", { className: "bar" }, buttons), rulesList("transform")];
  if (!run) return [el("div", { className: "bar" }, buttons), empty(NO_RUN)];
  const all = await api(`/api/recent/${run.id}`);
  const counts = { all: run.read, ok: run.clean - run.fixed, fixed: run.fixed, duplicate: run.duplicated, rejected: run.rejected };
  return [el("div", { className: "bar" }, buttons, runPicker()),
    el("div", { className: "bar", id: "filters" }, choices(Object.entries({ all: "Tất cả", ...STATUS }).map(([k, label]) => [k, `${label} ${format(counts[k])}`]), view.filter, key => { view.filter = key; draw(); })),
    beforeAfter(all, all.filter(r => view.filter === "all" || r.status === view.filter))];
}

function beforeAfter(all, rows) {
  // Cột có trong file trước, sau đó đến cột ETL tạo thêm
  const rename = { unit_price: "unit_cost", date: "date_key", month: "month_key" }, cleanKeys = new Set(all.flatMap(r => Object.keys(r.clean || {})));
  const target = key => cleanKeys.has(key) ? key : rename[key] || key;
  const keys = [...new Set(all.flatMap(r => Object.keys(r.raw)))].filter(k => k !== "broken_line");
  const text = value => String(value ?? "");
  return el("div", { className: "scroll" }, el("table", { id: "rows" }, head(["Dòng", "Kết quả", "Lý do", "", ...keys]), rows.map(row => {
    const span = row.clean ? 2 : 1, reason = row.issues.map(i => ERRORS[i.type] || i.type).join(", ");
    return el("tbody", { className: "record" }, el("tr", {}, el("td", { rowSpan: span, textContent: row.number }), el("td", { rowSpan: span }, tag([row.status, STATUS[row.status]])),
      el("td", { rowSpan: span, textContent: reason, title: row.issues.map(i => i.detail).join("; ") }), el("td", { className: "side", textContent: "Trước" }),
      row.raw.broken_line ? el("td", { colSpan: Math.max(1, keys.length), textContent: row.raw.broken_line }) : keys.map(k => cell(row.raw[k]))),
    row.clean && el("tr", {}, el("td", { className: "side", textContent: "Sau" }), keys.map(k => {
      const td = cell(row.clean[target(k)]);
      if (text(row.raw[k]) !== text(row.clean[target(k)])) td.className = "changed";
      return td;
    })));
  })));
}

function loadView() {
  const [tab, buttons] = tabs("load", [["rules", "Quy tắc"], ["result", "Kết quả"]]), bar = el("div", { className: "bar" }, buttons);
  if (tab === "rules") return [bar, rulesList("load")];
  if (!state.recent.length) return [bar, empty(NO_RUN)];
  return [bar, tableOf(["Lúc", "Nguồn", "Vào bảng", "Thêm mới", "Cập nhật"], state.recent.map(r => [r.time, r.source, r.table, format(r.inserted), format(r.clean - r.inserted)]))];
}

function browser(names, labels, action, slot = openName) {
  const box = el("div"), current = view.tab[slot] || names[0];
  api(`/api/tables/${current}`).then(rows => box.replaceChildren(rows.length ? tableOf(Object.keys(rows[0]), rows.map(Object.values)) : empty()), error => box.replaceChildren(failure(error)));
  return [el("div", { className: "bar" }, choices(names.map((n, i) => [n, labels[i]]), current, key => { view.tab[slot] = key; draw(); })), box, el("div", { style: "margin-top:14px" }, action)];
}
// GitHub Codespaces cấp cho mỗi cổng một tên miền riêng dạng ten-8000.app.github.dev
const portUrl = port => location.hostname.endsWith(".app.github.dev")
  ? `https://${location.hostname.replace(/-\d+\.app\.github\.dev$/, `-${port}.app.github.dev`)}` : `http://${location.hostname}:${port}`;
const external = (text, port, path = "") => el("a", { className: "button primary", href: `${portUrl(port)}${path}`, target: "_blank", rel: "noopener", textContent: text });

// ---------- Popup: kho dữ liệu ----------
// Bảng fact ở hai bên, dimension ở giữa, để đường nối chỉ đi giữa hai cột cạnh nhau
const ERD = [
  ["Kho dữ liệu", [["fact_orders"], ["dim_product", "dim_date", "dim_channel", "dim_partner"], ["fact_competitor_price", "fact_cogs", "fact_ads", "fact_fixed_cost"]]],
  ["Nhật ký ETL", [["etl_errors"], ["etl_runs"], ["etl_connectors"]]],
];

async function warehouseView() {
  const [tab, buttons] = tabs("warehouse", [["schema", "Sơ đồ quan hệ"], ["data", "Dữ liệu"], ["ask", "Hỏi kho dữ liệu"], ["trace", "Truy vết đơn"]]), bar = el("div", { className: "bar" }, buttons);
  if (tab === "ask") return [bar, ...(await askView())];
  if (tab === "trace") return [bar, ...(await traceView())];
  if (tab === "data") return [bar, ...browser(TABLES, TABLES.map(t => `${t} (${format(state.tables[t])})`), external("Mở Adminer", state.adminer_port), "table")];
  const schema = await api("/api/schema"), panel = el("aside", { className: "columns" });
  const order = ERD.flatMap(([, groups]) => groups.flat()).filter(name => schema.tables[name]);
  const linksOf = name => schema.links.filter(l => l.from === name || l.to === name);
  const foreign = (name, column) => schema.links.find(l => l.from === name && l.from_column === column);
  // Cột nối tới bảng nằm trên thì xếp lên trên, để các đường ít cắt nhau
  const rank = (name, column) => { const link = foreign(name, column); return link ? order.indexOf(link.to) : 99; };
  const badges = (name, c) => [Boolean(c.pk) && el("i", { className: "pk", textContent: "PK", title: "Khóa chính" }),
    foreign(name, c.name) && !foreign(name, c.name).soft && el("i", { className: "fk", textContent: "FK", title: "Khóa ngoại" })];
  const card = name => {
    const table = schema.tables[name], linked = new Set(linksOf(name).map(l => l.from === name ? l.from_column : l.to_column));
    const keys = table.columns.filter(c => c.pk || linked.has(c.name)).sort((a, b) => rank(name, a.name) - rank(name, b.name));
    const button = el("button", { className: "entity " + name.split("_")[0], onclick: () => select(name) },
      el("strong", {}, name, el("small", { textContent: format(table.rows) })),
      keys.map(c => { const row = el("span", {}, c.name, el("b", {}, badges(name, c))); row.dataset.column = c.name; return row; }),
      table.columns.length > keys.length && el("em", { textContent: `+ ${table.columns.length - keys.length} cột` }));
    button.dataset.table = name;
    return button;
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const board = el("div", { className: "board" }, ERD.map(([title, groups]) => [el("h3", { textContent: title }),
    el("div", { className: "groups" }, groups.map(names => el("div", {}, names.filter(n => schema.tables[n]).map(card))))]).flat());
  board.prepend(svg);

  function connect(selected) {
    const base = board.getBoundingClientRect(), box = (table, column) => board.querySelector(`[data-table="${table}"] [data-column="${column}"]`)?.getBoundingClientRect();
    const make = (tagName, attributes, text) => { const node = document.createElementNS(svg.namespaceURI, tagName); Object.entries(attributes).forEach(([k, v]) => node.setAttribute(k, v)); if (text) node.textContent = text; return node; };
    const links = schema.links.filter(l => box(l.from, l.from_column) && box(l.to, l.to_column));
    const active = l => l.from === selected || l.to === selected;
    svg.replaceChildren(...links.sort((a, b) => active(a) - active(b)).map(l => {
      const a = box(l.from, l.from_column), b = box(l.to, l.to_column), right = a.left < b.left, side = right ? 1 : -1;
      const x1 = (right ? a.right : a.left) - base.left, x2 = (right ? b.left : b.right) - base.left, y1 = a.top + a.height / 2 - base.top, y2 = b.top + b.height / 2 - base.top, middle = (x1 + x2) / 2;
      const anchor = s => s > 0 ? "start" : "end";
      return make("g", { class: (active(l) ? "on" : "") + (l.soft ? " soft" : "") }).appendChild(make("path", { d: `M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}` })).parentNode.appendChild(
        make("text", { x: x1 + side * 5, y: y1 - 5, "text-anchor": anchor(side) }, "n")).parentNode.appendChild(
        make("text", { x: x2 - side * 5, y: y2 - 5, "text-anchor": anchor(-side) }, l.soft ? "n" : "1")).parentNode;
    }));
  }

  function select(name) {
    view.schemaTable = name;
    const table = schema.tables[name], near = new Set([name, ...linksOf(name).flatMap(l => [l.from, l.to])]);
    board.querySelectorAll(".entity").forEach(e => {
      e.setAttribute("aria-pressed", e.dataset.table === name);
      e.classList.toggle("far", !near.has(e.dataset.table));
    });
    connect(name);
    panel.replaceChildren(el("h3", { textContent: name }), el("p", { className: "muted", textContent: `${table.comment}. ${format(table.rows)} dòng, ${table.columns.length} cột.` }),
      linksOf(name).length ? el("ul", { className: "relations" }, linksOf(name).map(l => {
        const out = l.from === name, other = out ? l.to : l.from;
        return el("li", {}, el("button", { textContent: other, onclick: () => select(other) }), el("span", { textContent: `${out ? l.from_column : l.to_column}, ${l.soft ? "n-n, đối chiếu" : out ? "n-1" : "1-n"}` }));
      })) : "",
      el("dl", {}, table.columns.map(c => [el("dt", {}, c.name, badges(name, c), el("small", { textContent: c.type.startsWith("enum") ? "enum" : c.type })),
        el("dd", { textContent: [c.type.startsWith("enum") && c.type.slice(5, -1).replaceAll("'", "").replaceAll(",", ", "), c.comment, c.computed && "MySQL tự tính", c.nullable && "có thể trống"].filter(Boolean).join(". ") })]).flat()),
      TABLES.includes(name) ? el("button", { textContent: "Xem dữ liệu", onclick: () => { view.tab.warehouse = "data"; view.tab.table = name; draw(); } }) : "");
    panel.scrollTop = 0;
  }
  // Chỉ đo được vị trí sau khi popup đã hiện; đo lại khi đổi kích thước
  new ResizeObserver((_, observer) => {
    if (!board.isConnected) return observer.disconnect();
    if (panel.firstChild) connect(view.schemaTable); else select(schema.tables[view.schemaTable] ? view.schemaTable : "fact_orders");
  }).observe(board);
  return [bar, el("div", { className: "schema" }, el("div", { className: "canvas" }, board,
    el("p", { className: "legend muted" }, el("i", { className: "pk", textContent: "PK" }), "khóa chính", el("i", { className: "fk", textContent: "FK" }), "khóa ngoại", el("i", { className: "line" }), "1-n", el("i", { className: "line dashed" }), "đối chiếu, không có khóa ngoại")), panel)];
}
// ---------- Hỏi kho dữ liệu: mỗi câu hỏi kinh doanh là một câu SQL chạy trên view ----------
const ERROR_ACTIONS = { FIXED: "Đã sửa", REJECTED: "Loại", DEDUPLICATED: "Bỏ dòng trùng" };
const isNumber = v => typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v));
const show = (key, v) => isNumber(v) ? format(v, /\(%\)|ROAS/.test(key) ? (key === "ROAS" ? 2 : 1) : 0) : (ERRORS[v] || ERROR_ACTIONS[v] || v);

function bars(rows, label, value) {
  const max = Math.max(...rows.map(r => Math.abs(Number(r[value])))) || 1;
  return el("div", { className: "bars" }, rows.map(r => {
    const v = Number(r[value]);
    return el("div", { className: "bar-row" }, el("span", { textContent: show(label, r[label]) }),
      el("div", { className: "bar-track" }, el("i", { className: v < 0 ? "neg" : "", style: `width:${Math.max(2, 100 * Math.abs(v) / max)}%` })),
      el("b", { textContent: show(value, r[value]) }));
  }));
}

// Câu 1: cột chồng theo kênh, mỗi màu một kênh
const PALETTE = ["#1f6fd0", "#e08a00", "#177245", "#8e44ad", "#b3261e"];
function stacked(rows, label, total) {
  const parts = Object.keys(rows[0]).filter(k => k !== label && k !== total), max = Math.max(...rows.map(r => Number(r[total]))) || 1;
  const legend = el("p", { className: "legend-row" }, parts.map((k, i) => el("span", {}, el("i", { style: `background:${PALETTE[i % 5]}` }), k)));
  return el("div", { className: "bars" }, legend, rows.map(r => el("div", { className: "bar-row" }, el("span", { textContent: r[label] }),
    el("div", { className: "bar-track stack" }, parts.map((k, i) => el("i", { title: `${k}: ${format(r[k])}`, style: `width:${100 * Number(r[k]) / max}%;background:${PALETTE[i % 5]}` }))),
    el("b", { textContent: format(r[total]) }))));
}

async function askView() {
  const list = await api("/api/questions"), current = view.question ?? 0, box = el("div", { className: "answer" }, empty("Đang chạy truy vấn..."));
  const menu = el("ol", { className: "questions" }, list.map(q => el("li", {}, el("button", {
    textContent: q.question, aria: { pressed: q.id === current }, onclick: () => { view.question = q.id; draw(); } }))));
  api(`/api/questions/${current}`).then(a => {
    if (!a.rows.length) return box.replaceChildren(empty(NO_RUN));
    const keys = Object.keys(a.rows[0]);
    box.replaceChildren(el("h3", { textContent: a.question }),
      el("p", { className: "muted", textContent: `Trả lời từ view ${a.view}. Biểu đồ: ${a.value} theo ${a.label}.` }),
      a.value === "Tổng" ? stacked(a.rows, a.label, a.value) : bars(a.rows, a.label, a.value),
      tableOf(keys, a.rows.map(r => keys.map(k => show(k, r[k])))),
      el("details", { className: "sql" }, el("summary", { textContent: "Xem câu SQL" }), el("pre", { textContent: a.sql })));
  }, error => box.replaceChildren(failure(error)));
  return [el("div", { className: "ask" }, menu, box)];
}

// ---------- Truy vết một mã đơn về file nguồn ----------
async function traceView() {
  const id = view.traceId || "", data = await api(`/api/trace?order_id=${encodeURIComponent(id)}`);
  const input = el("input", { value: id, placeholder: "Nhập mã đơn, ví dụ HD00016", aria: { label: "Mã đơn" } });
  const go = value => { view.traceId = value.trim(); draw(); };
  input.onkeydown = e => { if (e.key === "Enter") go(input.value); };
  const examples = el("p", { className: "muted" }, "Thử nhanh: ", data.examples.map(e => el("button", { className: "chip",
    textContent: `${e.record_id} (${ERRORS[e.error_type] || e.error_type})`, onclick: () => go(e.record_id) })));
  const out = [el("div", { className: "bar" }, input, el("button", { className: "primary", textContent: "Truy vết", onclick: () => go(input.value) })), examples];
  if (!id) return [...out, empty("Nhập một mã đơn để xem đơn đó đi từ file nguồn vào kho như thế nào.")];
  const revenue = data.rows.reduce((n, r) => n + Number(r.revenue), 0);
  out.push(el("p", { className: "trace-sum", textContent: data.rows.length
    ? `${data.rows.length} dòng của đơn ${id} đang nằm trong fact_orders, được tính ${format(revenue)} đồng doanh thu.`
    : `Không có dòng nào của đơn ${id} trong kho.` }));
  if (data.rows.length) out.push(tableOf(["Kênh", "SKU", "Ngày", "Trạng thái", "SL", "Đơn giá", "Giảm", "Doanh thu", "Phí", "Hoa hồng", "Giá do ETL điền", "File nguồn"],
    data.rows.map(r => [r.channel, r.sku, r.order_datetime, r.status, r.quantity, format(r.unit_price), format(r.discount), format(r.revenue), format(r.fee_total), format(r.commission), r.price_imputed ? tag(["fixed", "có"]) : "", r.source_file])));
  out.push(el("h3", { textContent: "Lỗi ETL đã ghi cho mã này" }), data.errors.length
    ? tableOf(["File", "Lỗi", "Xử lý", "SKU", "Giá trị gốc"], data.errors.map(e => [e.source_file, ERRORS[e.error_type] || e.error_type, tag(ACTIONS[e.action]), e.sku, e.detail]))
    : empty("Không có lỗi nào."));
  return out;
}

const biView = () => browser(Object.keys(VIEWS), Object.values(VIEWS), external("Mở dashboard", state.dashboard_port, "/dashboard/1#refresh=5"));

function logView() {
  const box = el("div");
  const show = async run => {
    try {
      const errors = await api(`/api/runs/${run.run_id}/errors`);
      box.replaceChildren(el("h3", { textContent: run.source_file }), run.message ? failure(run.message) : "",
        errors.length ? tableOf(["Lỗi", "Xử lý", "Mã", "SKU", "Chi tiết"], errors.map(e => [ERRORS[e.error_type] || e.error_type, tag(ACTIONS[e.action]), e.record_id, e.sku, e.detail])) : empty("Không có lỗi"));
      box.scrollIntoView({ block: "nearest" });
    } catch (error) { box.replaceChildren(failure(error)); }
  };
  const body = el("tbody", {}, state.runs.map(r => {
    const row = el("tr", { className: "click", tabIndex: 0, onclick: () => show(r) }, [r.time, r.source_file, tag(RUN_STATUS[r.status]), r.rows_read, r.rows_loaded, r.rows_fixed, r.rows_duplicated, r.rows_rejected].map(cell));
    row.onkeydown = e => { if (e.key === "Enter") show(r); };
    return row;
  }));
  const list = el("div", { className: "scroll", style: "max-height:38vh" }, el("table", {}, head(["Lúc", "File", "Trạng thái", "Đọc", "Nạp", "Sửa", "Trùng", "Loại"]), body));
  return [list, box];
}

const VIEWS_BY_NODE = { upload: ["Tải file", uploadView], api: ["Kết nối API", apiView], extract: ["Extract: đọc dữ liệu", extractView], transform: ["Transform: làm sạch", transformView],
  load: ["Load: nạp vào kho", loadView], warehouse: ["Kho MySQL", warehouseView], bi: ["Metabase", biView], log: ["Nhật ký", logView] };

let drawing = 0;
async function draw() {
  const name = openName, ticket = ++drawing;
  let content;
  try { content = await VIEWS_BY_NODE[name][1](); } catch (error) { content = [failure(error)]; }
  if (ticket === drawing && name === openName) $("dialogBody").replaceChildren(...content.filter(Boolean));
}

function openDialog(name) {
  openName = name;
  $("dialogTitle").textContent = VIEWS_BY_NODE[name][0];
  $("dialog").className = ["upload", "api"].includes(name) ? "small" : "";
  $("dialogBody").replaceChildren();
  if (state) draw(); else $("dialogBody").replaceChildren(failure("Chưa kết nối được máy chủ ETL"));
  $("dialog").showModal();
}

document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openDialog(b.dataset.open));
$("close").onclick = () => $("dialog").close();
$("dialog").onclose = () => openName = undefined;
let pressedBackdrop = false;  // bấm ra ngoài thì đóng, nhưng kéo chọn chữ từ trong ra ngoài thì không
// Dùng addEventListener: gán onclick mà trả về false sẽ chặn luôn các nút bên trong
$("dialog").addEventListener("mousedown", e => { pressedBackdrop = e.target === $("dialog"); });
$("dialog").addEventListener("click", e => { if (pressedBackdrop && e.target === $("dialog")) $("dialog").close(); });
// Lỡ thả file ngoài ô thì trình duyệt không mở file đó thay cho trang
["dragover", "drop"].forEach(type => addEventListener(type, e => e.preventDefault()));

$("reset").onclick = async () => {
  if (!confirm("Xóa toàn bộ dữ liệu bán hàng trong kho và tắt các kết nối API?")) return;
  $("reset").disabled = true;
  try {
    await api("/api/reset", { method: "POST" });
    document.querySelectorAll(".link span").forEach(s => s.textContent = "");
    $("caption").textContent = "";
    await refresh();
  } catch (error) { alert(error.message); }
  $("reset").disabled = false;
};

(async () => {
  try {
    state = await api("/api/status");
    lastPlayed = state.recent[0]?.id || 0;
    await refresh();
  } catch (error) { $("caption").textContent = error.message; }
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 2500);
})();

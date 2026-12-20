const $ = (selector) => document.querySelector(selector);
const rowsElement = $("#customer-rows");
const dialog = $("#customer-dialog");
const form = $("#customer-form");
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const stageOrder = ["Lead", "Qualified", "Negotiation", "Customer"];
let customers = [];
let toastTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers }
  });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const message = result?.errors ? Object.values(result.errors).join(" ") : result?.error || "Something went wrong.";
    throw new Error(message);
  }
  return result;
}

function stageClass(stage) {
  return `badge-${stage.toLowerCase()}`;
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function renderCustomers() {
  $("#table-count").textContent = customers.length;
  $("#nav-count").textContent = customers.length;
  $("#results-label").textContent = `Showing ${customers.length} customer${customers.length === 1 ? "" : "s"}`;
  $("#empty-state").classList.toggle("hidden", customers.length > 0);
  rowsElement.classList.toggle("hidden", customers.length === 0);
  rowsElement.innerHTML = customers.map((customer, index) => `
    <tr>
      <td><div class="company-cell"><span class="company-logo logo-${index % 6}">${escapeHtml(initials(customer.company))}</span><span class="company-name"><strong>${escapeHtml(customer.company)}</strong><small>${escapeHtml(customer.phone || "No phone added")}</small></span></div></td>
      <td><span class="stage-badge ${stageClass(customer.stage)}">${escapeHtml(customer.stage)}</span></td>
      <td><span class="contact-cell"><strong>${escapeHtml(customer.contact)}</strong><small>${escapeHtml(customer.email)}</small></span></td>
      <td class="deal-value">${currency.format(customer.value)}</td>
      <td><span class="owner-cell"><span class="owner-avatar">${escapeHtml(initials(customer.owner))}</span>${escapeHtml(customer.owner)}</span></td>
      <td>${escapeHtml(formatDate(customer.lastContact))}</td>
      <td class="row-actions"><button class="row-action-button" data-menu="${customer.id}" aria-label="Actions for ${escapeHtml(customer.company)}" aria-expanded="false">···</button></td>
    </tr>`).join("");
}

function renderPipeline(data) {
  const byStage = new Map(data.stages.map((item) => [item.stage, item]));
  const maxValue = Math.max(1, ...data.stages.map((item) => Number(item.value)));
  $("#pipeline-stages").innerHTML = stageOrder.map((stage) => {
    const item = byStage.get(stage) || { count: 0, value: 0 };
    const safeStage = stage.toLowerCase();
    const width = Number(item.value) ? Math.max(5, Number(item.value) / maxValue * 100) : 0;
    return `<div class="pipeline-stage"><div class="stage-topline"><strong>${stage}</strong><span>${item.count}</span></div>
      <div class="stage-track"><div class="stage-fill stage-${safeStage}" style="width:${width}%"></div></div>
      <div class="stage-meta">${currency.format(item.value)} in pipeline</div></div>`;
  }).join("");
}

async function refreshDashboard() {
  const data = await api("/api/dashboard");
  $("#metric-customers").textContent = data.customers;
  $("#metric-pipeline").textContent = currency.format(data.pipeline);
  $("#metric-leads").textContent = data.leads;
  $("#metric-won").textContent = data.won;
  renderPipeline(data);
}

async function refreshCustomers() {
  const params = new URLSearchParams();
  const query = $("#search-input").value.trim();
  const stage = $("#stage-filter").value;
  if (query) params.set("q", query);
  if (stage) params.set("stage", stage);
  customers = await api(`/api/customers?${params}`);
  renderCustomers();
}

async function refresh() {
  await Promise.all([refreshCustomers(), refreshDashboard()]);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function openDialog(customer) {
  form.reset();
  $("#form-error").classList.add("hidden");
  $("#customer-id").value = customer?.id || "";
  $("#dialog-title").textContent = customer ? "Edit customer" : "Add customer";
  $("#save-customer").textContent = customer ? "Save changes" : "Save customer";
  if (customer) {
    for (const [key, value] of Object.entries(customer)) {
      if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value ?? "";
    }
  } else {
    form.elements.owner.value = "Alex Morgan";
    form.elements.stage.value = "Lead";
    form.elements.value.value = "0";
  }
  dialog.showModal();
  form.elements.company.focus();
}

function closeDialog() {
  dialog.close();
}

$("#add-customer").addEventListener("click", () => openDialog());
$("#close-dialog").addEventListener("click", closeDialog);
$("#cancel-dialog").addEventListener("click", closeDialog);
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) closeDialog();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const saveButton = $("#save-customer");
  const errorBox = $("#form-error");
  saveButton.disabled = true;
  errorBox.classList.add("hidden");
  const customer = Object.fromEntries(new FormData(form).entries());
  customer.value = Number(customer.value);
  const id = $("#customer-id").value;
  try {
    await api(id ? `/api/customers/${id}` : "/api/customers", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(customer)
    });
    closeDialog();
    await refresh();
    showToast(id ? "Customer updated successfully." : "Customer added successfully.");
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.classList.remove("hidden");
  } finally {
    saveButton.disabled = false;
  }
});

rowsElement.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-menu]");
  if (!button) return;
  const existing = document.querySelector(".row-menu");
  if (existing) existing.remove();
  const customer = customers.find((item) => item.id === Number(button.dataset.menu));
  if (!customer) return;
  const menu = document.createElement("div");
  menu.className = "row-menu";
  menu.innerHTML = `<button type="button" data-edit="${customer.id}">Edit customer</button><button type="button" class="delete-action" data-delete="${customer.id}">Delete customer</button>`;
  button.setAttribute("aria-expanded", "true");
  button.parentElement.append(menu);
});

document.addEventListener("click", async (event) => {
  const edit = event.target.closest("[data-edit]");
  const remove = event.target.closest("[data-delete]");
  if (edit) {
    const customer = customers.find((item) => item.id === Number(edit.dataset.edit));
    if (customer) openDialog(customer);
  } else if (remove) {
    const customer = customers.find((item) => item.id === Number(remove.dataset.delete));
    if (customer && window.confirm(`Delete ${customer.company} from your customers? This cannot be undone.`)) {
      try {
        await api(`/api/customers/${customer.id}`, { method: "DELETE" });
        await refresh();
        showToast("Customer deleted.");
      } catch (error) {
        showToast(error.message);
      }
    }
  } else if (!event.target.closest(".row-actions")) {
    document.querySelector(".row-menu")?.remove();
    document.querySelectorAll("[data-menu]").forEach((button) => button.setAttribute("aria-expanded", "false"));
  }
});

let searchTimer;
$("#search-input").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => refreshCustomers().catch((error) => showToast(error.message)), 180);
});
$("#stage-filter").addEventListener("change", () => refreshCustomers().catch((error) => showToast(error.message)));
$("#clear-filters").addEventListener("click", () => {
  $("#search-input").value = "";
  $("#stage-filter").value = "";
  refreshCustomers().catch((error) => showToast(error.message));
});
$("#pipeline-filter").addEventListener("click", () => {
  $("#stage-filter").value = "";
  $("#search-input").focus();
  refreshCustomers().catch((error) => showToast(error.message));
});
$("#export-button").addEventListener("click", () => {
  const headings = ["Company", "Contact", "Email", "Phone", "Stage", "Deal value", "Owner", "Last contact", "Notes"];
  const values = customers.map((customer) => [
    customer.company, customer.contact, customer.email, customer.phone, customer.stage,
    customer.value, customer.owner, customer.lastContact, customer.notes
  ]);
  const csv = [headings, ...values].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "northstar-customers.csv";
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("Customer list exported.");
});
$("#mobile-menu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    $("#search-input").focus();
  }
});

refresh().catch((error) => {
  showToast(error.message);
  $("#results-label").textContent = "Unable to load customers";
});

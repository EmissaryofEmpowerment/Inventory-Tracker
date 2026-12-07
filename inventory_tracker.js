(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const API = "/api";
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  };

  let data = { items: [], entries: [] };
  let adminToken = sessionStorage.getItem("inventoryAdminToken") || "";
  let saveTimer = null;
  let isSaving = false;

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    const response = await fetch(`${API}${path}`, { ...options, headers });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && path !== "/admin/login") {
        adminToken = "";
        sessionStorage.removeItem("inventoryAdminToken");
        setAdminMode(false);
      }
      throw new Error(result.error || `Request failed (${response.status})`);
    }
    return result;
  }

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));

  function selectedItem() {
    return data.items.find(x => x.id === $("itemSelect").value);
  }

  function renderItems() {
    const order = $("sortOrder").value;
    const items = [...data.items].sort((a,b) =>
      String(a.brand || "").localeCompare(String(b.brand || ""), undefined, { sensitivity:"base" }) * (order === "asc" ? 1 : -1)
    );
    const current = $("itemSelect").value;
    $("itemSelect").innerHTML = '<option value="">-- Select an inventory item --</option>' +
      items.map(x => `<option value="${esc(x.id)}">${esc(x.brand)}</option>`).join("");
    if (items.some(x => x.id === current)) $("itemSelect").value = current;
    $("deleteItemSelect").innerHTML = items.map(x =>
      `<option value="${esc(x.id)}">${esc(x.brand)} — ${esc(x.description || "")}</option>`
    ).join("");
    updatePreview();
  }

  function updatePreview() {
    const item = selectedItem();
    $("entryPanel").classList.toggle("hidden", !item);
    $("itemPreview").classList.toggle("hidden", !item);
    if (!item) return;
    $("itemName").textContent = item.brand || "";
    $("itemDescription").textContent = item.description || "";
    if (item.image) {
      $("itemImage").src = item.image;
      $("itemImage").alt = `Picture of ${item.brand || "inventory item"}`;
      $("itemImage").classList.remove("hidden");
    } else {
      $("itemImage").removeAttribute("src");
      $("itemImage").alt = "";
      $("itemImage").classList.add("hidden");
    }
    const existing = data.entries.find(e => e.itemId === item.id && e.date === today());
    $("quantity").value = existing ? existing.quantity : "";
    $("quantitySlider").value = existing ? Math.min(1000, existing.quantity) : 0;
    $("person").value = existing ? existing.person : "";
    $("entryDate").value = today();
    $("saveStatus").textContent = existing
      ? "Today's shared entry is loaded. Changes save automatically."
      : "Complete the required fields to save this entry.";
  }

  async function loadData() {
    $("loadStatus").textContent = "Loading shared inventory…";
    try {
      const result = await api("/inventory");
      data = normalizeData(result.data);
      renderItems();
      $("loadStatus").textContent = `Shared inventory loaded (${data.items.length} items).`;
    } catch (error) {
      $("loadStatus").textContent = `Could not load shared inventory: ${error.message}`;
      $("itemSelect").innerHTML = '<option value="">Unable to load inventory</option>';
    }
  }

  function normalizeData(value) {
    const items = Array.isArray(value?.items) ? value.items : [];
    const entries = Array.isArray(value?.entries) ? value.entries : [];
    return {
      items: items.map(x => ({
        id: String(x.id || crypto.randomUUID()),
        brand: String(x.brand || x.name || ""),
        description: String(x.description || x.item || ""),
        image: typeof x.image === "string" ? x.image : ""
      })),
      entries: entries.filter(e => e && e.itemId != null).map(e => ({
        itemId: String(e.itemId),
        quantity: Number(e.quantity),
        person: String(e.person || ""),
        date: String(e.date || ""),
        updatedAt: e.updatedAt || ""
      }))
    };
  }

  async function saveEntry() {
    const item = selectedItem();
    if (!item) return;
    const q = $("quantity").value;
    const person = $("person").value.trim();
    if (q === "" || !Number.isInteger(Number(q)) || Number(q) < 0 || person === "") {
      $("saveStatus").textContent = "Enter a whole-number quantity and your name. Both are required.";
      return;
    }

    $("saveStatus").textContent = "Saving to shared inventory…";
    isSaving = true;
    try {
      const result = await api("/entry", {
        method: "POST",
        body: JSON.stringify({ itemId:item.id, quantity:Number(q), person, date:today() })
      });
      data = normalizeData(result.data);
      $("saveStatus").textContent = `Saved to shared inventory at ${new Date().toLocaleTimeString()}.`;
    } catch (error) {
      $("saveStatus").textContent = `Save failed: ${error.message}. Please try again.`;
    } finally {
      isSaving = false;
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveEntry, 350);
  }

  function setAdminMode(enabled) {
    $("adminPanel").hidden = !enabled;
    $("adminPanel").classList.toggle("hidden", !enabled);
    $("adminLogin").classList.toggle("hidden", enabled);
  }

  $("sortOrder").addEventListener("change", renderItems);
  $("itemSelect").addEventListener("change", updatePreview);
  $("quantity").addEventListener("input", () => {
    const n = Number($("quantity").value);
    if ($("quantity").value !== "" && Number.isFinite(n)) $("quantitySlider").value = Math.max(0, Math.min(1000, n));
    scheduleSave();
  });
  $("quantitySlider").addEventListener("input", () => {
    $("quantity").value = $("quantitySlider").value;
    scheduleSave();
  });
  $("person").addEventListener("input", scheduleSave);

  $("loginButton").addEventListener("click", async () => {
    const password = $("adminPassword").value;
    $("adminPassword").value = "";
    $("loginStatus").textContent = "Verifying…";
    try {
      const result = await api("/admin/login", {
        method:"POST",
        body:JSON.stringify({ password })
      });
      adminToken = result.token;
      sessionStorage.setItem("inventoryAdminToken", adminToken);
      setAdminMode(true);
      $("loginStatus").textContent = "";
    } catch (error) {
      $("loginStatus").textContent = error.message || "Administrator sign-in failed.";
    }
  });

  $("adminLogout").addEventListener("click", () => {
    adminToken = "";
    sessionStorage.removeItem("inventoryAdminToken");
    setAdminMode(false);
    $("loginStatus").textContent = "Signed out.";
  });

  $("addItem").addEventListener("click", async () => {
    const brand = $("newItemName").value.trim();
    const description = $("newItemDescription").value.trim();
    if (!brand || !description) {
      alert("Enter both a brand and an item name.");
      return;
    }
    let image = "";
    const file = $("newItemImage").files[0];
    if (file) {
      if (!file.type.startsWith("image/")) { alert("Choose an image file."); return; }
      if (file.size > 2_000_000) { alert("Please choose an image smaller than 2 MB."); return; }
      image = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    try {
      const result = await api("/admin/items", {
        method:"POST",
        body:JSON.stringify({ brand, description, image })
      });
      data = normalizeData(result.data);
      $("newItemName").value = "";
      $("newItemDescription").value = "";
      $("newItemImage").value = "";
      renderItems();
      $("loadStatus").textContent = "Inventory item added to shared inventory.";
    } catch (error) { alert(`Could not add item: ${error.message}`); }
  });

  $("deleteItem").addEventListener("click", async () => {
    const id = $("deleteItemSelect").value;
    const item = data.items.find(x => x.id === id);
    if (!item || !confirm(`Delete "${item.brand}" and its saved entries?`)) return;
    try {
      const result = await api(`/admin/items/${encodeURIComponent(id)}`, { method:"DELETE" });
      data = normalizeData(result.data);
      if ($("itemSelect").value === id) $("itemSelect").value = "";
      renderItems();
      $("loadStatus").textContent = "Item and its entries deleted from shared inventory.";
    } catch (error) { alert(`Could not delete item: ${error.message}`); }
  });

  $("exportData").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(data,null,2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "inventory-backup.json"; a.click();
    URL.revokeObjectURL(url);
  });

  $("importData").addEventListener("click", async () => {
    const file = $("importFile").files[0];
    if (!file) { alert("Choose a JSON backup file first."); return; }
    if (!confirm("Importing will replace the entire shared inventory. Continue?")) return;
    try {
      const imported = normalizeData(JSON.parse(await file.text()));
      const result = await api("/admin/import", {
        method:"POST",
        body:JSON.stringify(imported)
      });
      data = normalizeData(result.data);
      renderItems();
      $("loadStatus").textContent = "JSON backup imported successfully.";
      $("importFile").value = "";
    } catch (error) { alert(`Import failed: ${error.message}`); }
  });

  $("makeQr").addEventListener("click", () => {
    const url = $("pageUrl").value.trim();
    if (!/^https?:\/\//i.test(url)) {
      $("qr").textContent = "Enter a published URL beginning with https:// or http://.";
      return;
    }
    const img = document.createElement("img");
    img.alt = "QR code linking to the inventory webpage";
    img.src = "https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=" + encodeURIComponent(url);
    $("qr").replaceChildren(img);
  });

  $("entryDate").value = today();
  setAdminMode(Boolean(adminToken));
  loadData();
  // Refresh the shared list periodically so users see changes made by other devices.
  setInterval(async () => {
    if (document.visibilityState !== "visible" || isSaving || selectedItem() && $("person") === document.activeElement) return;
    const selectedId = $("itemSelect").value;
    try {
      const result = await api("/inventory");
      data = normalizeData(result.data);
      renderItems();
      if (selectedId) $("itemSelect").value = selectedId;
    } catch (_) { /* Keep the last successfully loaded view. */ }
  }, 15000);
})();

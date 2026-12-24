const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function extractErrorMessage(payload, fallbackStatus) {
  if (!payload) {
    return `Request failed with status ${fallbackStatus}.`;
  }
  if (typeof payload.detail === "string") {
    return payload.detail;
  }
  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    return payload.detail
      .map((err) => {
        const loc = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : "";
        return loc && loc !== "body" ? `${loc}: ${err.msg}` : err.msg;
      })
      .join(" | ");
  }
  if (typeof payload.message === "string") {
    return payload.message;
  }
  return `Request failed with status ${fallbackStatus}.`;
}

async function apiRequest(path, { method = "GET", body, token } = {}) {
  const headers = {
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Unable to connect to the MEDVOX server. Please verify the backend is running.",
      0
    );
  }

  if (response.status === 204) {
    return null;
  }

  let payload = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    payload = await response.json();
  }

  if (!response.ok) {
    throw new ApiError(extractErrorMessage(payload, response.status), response.status, payload);
  }

  return payload;
}

function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

export const healthApi = {
  check: () => apiRequest("/api/health"),
};

export const authApi = {
  register: (data) => apiRequest("/api/auth/register", { method: "POST", body: data }),
  login: (data) => apiRequest("/api/auth/login", { method: "POST", body: data }),
  logout: (token) => apiRequest("/api/auth/logout", { method: "POST", token }),
  me: (token) => apiRequest("/api/auth/me", { token }),
  updateProfile: (token, data) =>
    apiRequest("/api/auth/me", { method: "PUT", body: data, token }),
  forgotPassword: (email) =>
    apiRequest("/api/auth/forgot-password", { method: "POST", body: { email } }),
  resetPassword: (token, password) =>
    apiRequest("/api/auth/reset-password", { method: "POST", body: { token, password } }),
};

export const medicinesApi = {
  search: (params = {}) => apiRequest(`/api/medicines${buildQuery(params)}`),
  getById: (id, params = {}) => apiRequest(`/api/medicines/${id}${buildQuery(params)}`),
};

export const pharmaciesApi = {
  listTowns: () => apiRequest("/api/pharmacies/towns"),
  list: (params = {}) => apiRequest(`/api/pharmacies${buildQuery(params)}`),
  liveNearby: (params = {}) => apiRequest(`/api/pharmacies/live-nearby${buildQuery(params)}`),
  geocode: (q) => apiRequest(`/api/pharmacies/geocode${buildQuery({ q })}`),
  getById: (id, params = {}) => apiRequest(`/api/pharmacies/${id}${buildQuery(params)}`),
};

export const requestsApi = {
  listMine: (token) => apiRequest("/api/medicine-requests", { token }),
  create: (token, data) =>
    apiRequest("/api/medicine-requests", { method: "POST", body: data, token }),
};

export const addressesApi = {
  list: (token) => apiRequest("/api/addresses", { token }),
  create: (token, data) => apiRequest("/api/addresses", { method: "POST", body: data, token }),
  update: (token, id, data) =>
    apiRequest(`/api/addresses/${id}`, { method: "PUT", body: data, token }),
  remove: (token, id) => apiRequest(`/api/addresses/${id}`, { method: "DELETE", token }),
};

export const ordersApi = {
  listMine: (token, scope = "all") =>
    apiRequest(`/api/orders${buildQuery({ scope })}`, { token }),
  getById: (token, id) => apiRequest(`/api/orders/${id}`, { token }),
  getReorderDraft: (token, id) => apiRequest(`/api/orders/${id}/reorder-draft`, { token }),
  create: (token, data) => apiRequest("/api/orders", { method: "POST", body: data, token }),
};

export const notificationsApi = {
  list: (token, params = {}) =>
    apiRequest(`/api/notifications${buildQuery(params)}`, { token }),
  markRead: (token, id) =>
    apiRequest(`/api/notifications/${id}/read`, { method: "POST", token }),
  markAllRead: (token) =>
    apiRequest("/api/notifications/read-all", { method: "POST", token }),
};

export const remindersApi = {
  list: (token) => apiRequest("/api/reminders", { token }),
  create: (token, data) => apiRequest("/api/reminders", { method: "POST", body: data, token }),
  remove: (token, id) => apiRequest(`/api/reminders/${id}`, { method: "DELETE", token }),
};

export const portalAuthApi = {
  login: (data) => apiRequest("/api/portal/login", { method: "POST", body: data }),
  registerOwner: (data) => apiRequest("/api/portal/register", { method: "POST", body: data }),
  me: (token) => apiRequest("/api/portal/me", { token }),
};

export const ownerApi = {
  listPharmacies: (token) => apiRequest("/api/owner/pharmacies", { token }),
  createPharmacy: (token, data) =>
    apiRequest("/api/owner/pharmacies", { method: "POST", body: data, token }),
  updatePharmacy: (token, pharmacyId, data) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}`, { method: "PATCH", body: data, token }),
  getInventory: (token, pharmacyId) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}/inventory`, { token }),
  exportInventory: async (token, pharmacyId) => {
    const response = await fetch(
      `${API_BASE}/api/owner/pharmacies/${pharmacyId}/inventory/export`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok) throw new ApiError("Unable to export inventory.", response.status);
    return response.blob();
  },
  upsertInventory: (token, pharmacyId, data) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}/inventory`, {
      method: "POST",
      body: data,
      token,
    }),
  deleteInventory: (token, pharmacyId, inventoryId) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}/inventory/${inventoryId}`, {
      method: "DELETE",
      token,
    }),
  importInventoryCsv: (token, pharmacyId, csvContent) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}/inventory/import`, {
      method: "POST",
      body: { csv_content: csvContent },
      token,
    }),
  checkExpiringInventory: (token, pharmacyId, days = 30) =>
    apiRequest(`/api/owner/pharmacies/${pharmacyId}/inventory/check-expiring${buildQuery({ days })}`, {
      method: "POST",
      token,
    }),
  getAnalytics: (token, pharmacyId, period = "weekly") =>
    apiRequest(`/api/owner/analytics${buildQuery({ pharmacy_id: pharmacyId, period })}`, {
      token,
    }),
  listOrders: (token, pharmacyId) =>
    apiRequest(`/api/owner/orders${buildQuery({ pharmacy_id: pharmacyId })}`, { token }),
  updateOrderStatus: (token, orderId, data) =>
    apiRequest(`/api/owner/orders/${orderId}/status`, { method: "PATCH", body: data, token }),
  updateRiderLocation: (token, orderId, data) =>
    apiRequest(`/api/owner/orders/${orderId}/location`, { method: "PATCH", body: data, token }),
  listRequests: (token) => apiRequest("/api/owner/medicine-requests", { token }),
  updateRequest: (token, requestId, data) =>
    apiRequest(`/api/owner/medicine-requests/${requestId}`, { method: "PATCH", body: data, token }),
  listIoTReadings: (token, pharmacyId, limit = 40) =>
    apiRequest(`/api/owner/iot/readings${buildQuery({ pharmacy_id: pharmacyId, limit })}`, {
      token,
    }),
  ingestIoTReading: (token, data) =>
    apiRequest("/api/owner/iot/readings", { method: "POST", body: data, token }),
  runForecast: (token, pharmacyId, lookbackDays = 30, horizonDays = 14) =>
    apiRequest(
      `/api/owner/forecast/run${buildQuery({
        pharmacy_id: pharmacyId,
        lookback_days: lookbackDays,
        horizon_days: horizonDays,
      })}`,
      { method: "POST", token }
    ),
};

export const adminApi = {
  overview: (token) => apiRequest("/api/admin/overview", { token }),
  listPharmacies: (token) => apiRequest("/api/admin/pharmacies", { token }),
  verifyPharmacy: (token, pharmacyId, data) =>
    apiRequest(`/api/admin/pharmacies/${pharmacyId}/verify`, {
      method: "PATCH",
      body: data,
      token,
    }),
  listUsers: (token) => apiRequest("/api/admin/users", { token }),
  listAuditLogs: (token, limit = 50) =>
    apiRequest(`/api/admin/audit-logs${buildQuery({ limit })}`, { token }),
  systemCapabilities: () => apiRequest("/api/system/capabilities"),
};

export function createLiveWebSocketUrl() {
  if (typeof window === "undefined") return "";
  if (API_BASE && API_BASE.startsWith("http")) {
    return `${API_BASE.replace(/^http/, "ws")}/ws/live`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/live`;
}

export const townApi = {
  overview: (params = {}) => apiRequest(`/api/town/overview${buildQuery(params)}`),
};

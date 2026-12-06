const API_ORIGIN = (
    import.meta.env.VITE_API_URL ||
    "https://condominio-q18.onrender.com"
).replace(/\/+$/, "");

export const API_BASE = `${API_ORIGIN}/api`;

export { API_ORIGIN };
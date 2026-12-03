const SUPABASE_URL = "https://xawnpijbhtrrclkkzsaj.supabase.co";

const SUPABASE_KEY = "TU_CLAVE_SB_PUBLISHABLE";

window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

console.log("Supabase inicializado");

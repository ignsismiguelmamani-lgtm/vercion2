const SUPABASE_URL = "https://xawnpijbhtrrclkkzsaj.supabase.co";

const SUPABASE_KEY = "sb_secret_zQD6xl7wC8PNZMlasaoezA_Uki-qFDh";

window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

console.log("Supabase inicializado");

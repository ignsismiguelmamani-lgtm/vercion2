const SUPABASE_URL = "sb_publishable_zNaAcwYFcLawWZBtPSYfIQ_gVjOjQVc";

const SUPABASE_KEY = "sb_secret_zQD6xl7wC8PNZMlasaoezA_Uki-qFDh";

window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

console.log("Supabase inicializado");

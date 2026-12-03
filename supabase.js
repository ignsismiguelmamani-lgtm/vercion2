const SUPABASE_URL = "https://xawnpijbhtrrclkkzsaj.supabase.co";

const SUPABASE_KEY = "sb_publishable_zNaAcwYFcLawWZBtPSYfIQ_gVjOjQVc";

window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

console.log("Supabase inicializado");

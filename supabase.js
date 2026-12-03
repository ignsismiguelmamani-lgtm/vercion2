const SUPABASE_URL = "sb_publishable_zNaAcwYFcLawWZBtPSYfIQ_gVjOjQVc";

const SUPABASE_KEY = "sb_secret_sqo4xJTiRndXDNPhHTi5rw_Kg1mcRfC";

window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

console.log("Supabase inicializado");

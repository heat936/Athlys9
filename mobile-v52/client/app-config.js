// Public publishable client configuration for isolated V10 field-testing only.
// No Supabase secret/service_role key. Never use the main Athlys app project here.
window.ATHLYS_CONFIG = {
  nutritionPreview: true,
  nutritionVisionPreview: false,
  url: "https://avonfqgechvrnqxmbufn.supabase.co",
  anonKey: "sb_publishable_DmH8goDuKIUhmxhATfKanQ_emVtrEeT"
};
window.ATHLYS_FIELD_TRIAL = Object.freeze({mode:"closed-pilot",environment:"staging",version:"V10 IRL QA"});

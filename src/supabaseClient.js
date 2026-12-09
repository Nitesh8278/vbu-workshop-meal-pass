import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://efafpyvjkfyiwlzalonv.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_0QlivYda8xOGusYJuKmjDg_Mwje-FMc';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
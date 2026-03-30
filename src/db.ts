import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

// ✅ STRICT ENV VALIDATION (NO FALLBACKS)
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("❌ Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in .env");
}

// ✅ SINGLE SOURCE OF TRUTH CLIENT
export const supabase = createClient(supabaseUrl, supabaseKey);

// -------------------------------------------------------------
// Simulation Functions
// -------------------------------------------------------------

export async function createSimulation(founderId: string, domain: string) {
  if (!founderId || !domain) {
    throw new Error("founderId and domain are required");
  }

  const { data, error } = await supabase
    .from('simulations')
    .insert([
      {
        founder_id: founderId,
        domain,
        current_stage: 1,
        resource_capital: 1000,
        resource_trust: 100
      }
    ])
    .select()
    .single();

  if (error) throw new Error(`Create Simulation Error: ${error.message}`);

  // Auto-join founder
  const { error: memberError } = await supabase
    .from('simulation_members')
    .insert([
      {
        simulation_id: data.id,
        profile_id: founderId
      }
    ]);

  if (memberError) {
    throw new Error(`Simulation Member Insert Error: ${memberError.message}`);
  }

  return data;
}

// -------------------------------------------------------------

export async function getSimulation(simId: string) {
  const { data, error } = await supabase
    .from('simulations')
    .select('*')
    .eq('id', simId)
    .single();

  if (error) throw new Error(`Get Simulation Error: ${error.message}`);
  return data;
}

// -------------------------------------------------------------

export async function joinSimulation(simId: string, coFounderId: string) {
  const { data, error } = await supabase
    .from('simulation_members')
    .insert([
      {
        simulation_id: simId,
        profile_id: coFounderId
      }
    ])
    .select();

  if (error) throw new Error(`Join Simulation Error: ${error.message}`);
  return data;
}

// -------------------------------------------------------------

export async function addDecisionLog(
  simId: string,
  actorId: string | null,
  actionType: string,
  content: string,
  turnNumber: number,
  metadata: any = {}
) {
  const { data, error } = await supabase
    .from('decision_logs')
    .insert([
      {
        simulation_id: simId,
        actor_id: actorId,
        turn_number: turnNumber,
        action_type: actionType,
        content,
        metadata
      }
    ])
    .select()
    .single();

  if (error) throw new Error(`Decision Log Error: ${error.message}`);
  return data;
}

// -------------------------------------------------------------

export async function getDecisionLogs(simId: string) {
  const { data, error } = await supabase
    .from('decision_logs')
    .select('*')
    .eq('simulation_id', simId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(`Fetch Logs Error: ${error.message}`);
  return data;
}

// -------------------------------------------------------------

export async function updateSimulationResources(
  simId: string,
  newCapital: number,
  newTrust: number
) {
  const { data, error } = await supabase
    .from('simulations')
    .update({
      resource_capital: newCapital,
      resource_trust: newTrust
    })
    .eq('id', simId)
    .select()
    .single();

  if (error) throw new Error(`Update Resources Error: ${error.message}`);
  return data;
}
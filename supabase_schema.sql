-- Social Entrepreneurship Simulator Database Schema

-- Enums
CREATE TYPE user_role AS ENUM ('founder', 'co_founder', 'general_user');

-- 1. Profiles Table
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT,
    role user_role NOT NULL DEFAULT 'general_user',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Simulations Table
-- Stores the active state of a simulation run.
CREATE TABLE simulations (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    founder_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    domain TEXT, -- e.g., 'Mental Health', 'EdTech'
    current_stage INT DEFAULT 0,
    resource_capital INT DEFAULT 1000, -- Dynamic resource tracking
    resource_trust INT DEFAULT 100,
    stakeholder_ego JSONB DEFAULT '{}', -- Ego modifiers per stakeholder
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Link Co-Founders to a Simulation (Many-to-Many)
CREATE TABLE simulation_members (
    simulation_id UUID REFERENCES simulations(id) ON DELETE CASCADE,
    profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY(simulation_id, profile_id)
);

-- 3. Decision Logs / Chat History Table
-- This functions as the dynamic memory storage. Every action, user input, AI consequence is stored here.
CREATE TABLE decision_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    simulation_id UUID NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL, -- Who made the decision
    turn_number INT NOT NULL,
    action_type TEXT NOT NULL, -- e.g., 'PITCH_SUBMISSION', 'USER_DECISION', 'AI_CONSEQUENCE', 'BLACK_SWAN'
    content TEXT NOT NULL, -- The user's input or AI's formatted response
    metadata JSONB DEFAULT '{}', -- Deltas, insights, timeframe projections
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Row Level Security (RLS) setup placeholder (can be configured in Supabase UI)
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE decision_logs ENABLE ROW LEVEL SECURITY;

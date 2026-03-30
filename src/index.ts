import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';

import {
    supabase,
    createSimulation,
    getSimulation,
    joinSimulation,
    addDecisionLog,
    getDecisionLogs,
    updateSimulationResources
} from './db';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;

// ✅ STRICT ENV CHECK
if (!process.env.GEMINI_API_KEY) {
    throw new Error("Missing GEMINI_API_KEY in .env");
}

// ✅ Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.use(cors());
app.use(express.json());

// -------------------------------------------------------------
// ✅ TEST ROUTE (VERY IMPORTANT)
// -------------------------------------------------------------
app.get('/api/test-db', async (req: Request, res: Response) => {
    try {
        const { data, error } = await supabase
            .from('simulations')
            .select('*')
            .limit(1);

        if (error) throw error;

        res.json({
            success: true,
            message: "Supabase connected successfully",
            data
        });
    } catch (err: any) {
        res.status(500).json({
            success: false,
            error: err.message
        });
    }
});

app.get('/api/test-gemini', async (req, res) => {
    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

        const result = await model.generateContent("Say hello");

        res.json({ output: result.response.text() });
    } catch (err: any) {
        res.json({ error: err.message });
    }
});

// -------------------------------------------------------------
// Core Simulation Endpoints
// -------------------------------------------------------------
app.post('/api/simulations/create', async (req: Request, res: Response) => {
    try {
        const { founderId, domain } = req.body;

        if (!founderId || !domain) {
            return res.status(400).json({ error: "founderId and domain are required" });
        }

        const sim = await createSimulation(founderId, domain);

        res.json({ success: true, simulation: sim });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/simulations/:id/join', async (req: Request, res: Response) => {
    try {
        const { coFounderId } = req.body;
        const simId = req.params.id as string;

        if (!simId || typeof simId !== 'string') {
            return res.status(400).json({ error: "Invalid simId" });
        }

        if (!coFounderId) {
            return res.status(400).json({ error: "coFounderId is required" });
        }

        await joinSimulation(simId, coFounderId);

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/simulations/:id', async (req: Request, res: Response) => {
    try {
        const simId = req.params.id as string;

        const sim = await getSimulation(simId);
        const logs = await getDecisionLogs(simId);

        res.json({ success: true, simulation: sim, history: logs });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

// -------------------------------------------------------------
// AI: Pitch Analysis
// -------------------------------------------------------------
app.post('/api/ai/pitch', async (req: Request, res: Response) => {
    try {
        const { simId, actorId, pitchText } = req.body;

        if (!simId || !pitchText) {
            return res.status(400).json({ error: 'simId and pitchText are required.' });
        }

        const model = genAI.getGenerativeModel({
            model: 'gemini-2.5-flash',
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: SchemaType.OBJECT,
                    properties: {
                        domainCategory: { type: SchemaType.STRING },
                        trustScoreEstimate: { type: SchemaType.INTEGER },
                        gapAnalysisQuestions: {
                            type: SchemaType.ARRAY,
                            items: { type: SchemaType.STRING }
                        }
                    },
                    required: ["domainCategory", "trustScoreEstimate", "gapAnalysisQuestions"]
                }
            }
        });

        const prompt = `Evaluate this startup pitch and return domain, trust score, and 3 gap questions:
    "${pitchText}"`;

        const result = await model.generateContent(prompt);
        const responseData = JSON.parse(result.response.text());

        await addDecisionLog(simId, actorId, 'PITCH_SUBMISSION', pitchText, 0, responseData);

        res.json({ success: true, analysis: responseData });

    } catch (error: any) {
        console.error("FULL AI ERROR:", error);
        res.status(500).json({
            error: error.message || "Pitch analysis failed",
            details: error
        });
    }
});

// -------------------------------------------------------------
// AI: Consequence Engine
// -------------------------------------------------------------
app.post('/api/ai/consequence', async (req: Request, res: Response) => {
    try {
        const { simId, actorId, userAction } = req.body;

        const simulationState = await getSimulation(simId);
        const rawLogs = await getDecisionLogs(simId);

        // -----------------------------
        // PRE-CHECK (GAME ALREADY OVER)
        // -----------------------------
        if (
            simulationState.resource_capital <= 0 ||
            simulationState.resource_trust <= 0
        ) {
            return res.status(400).json({
                gameOver: true,
                reason:
                    simulationState.resource_capital <= 0
                        ? "Bankruptcy"
                        : "Loss of Trust"
            });
        }

        // Auto Turn System
        const nextTurn = rawLogs.length;

        // -----------------------------
        // MEMORY COMPRESSION
        // -----------------------------
        const firstLogs = rawLogs.slice(0, 2);
        const lastLogs = rawLogs.slice(-8);

        let compressedLogs;

        if (rawLogs.length > 10) {
            compressedLogs = [
                ...firstLogs,
                { turn_number: "...", action_type: "SYSTEM", content: "...[Older history compressed]..." },
                ...lastLogs
            ];
        } else {
            compressedLogs = rawLogs;
        }

        const decisionHistory = compressedLogs
            .map((log: any) => `[Turn ${log.turn_number}] ${log.action_type}: ${log.content}`)
            .join('\n');

        const model = genAI.getGenerativeModel({
            model: 'gemini-2.5-flash',
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: SchemaType.OBJECT,
                    properties: {
                        immediateDelta: {
                            type: SchemaType.OBJECT,
                            properties: {
                                capitalDelta: { type: SchemaType.INTEGER },
                                trustDelta: { type: SchemaType.INTEGER }
                            }
                        },
                        hiddenInsight: { type: SchemaType.STRING },
                        timelineProjection: { type: SchemaType.STRING },
                        narrativeResponse: { type: SchemaType.STRING }
                    },
                    required: ["immediateDelta", "hiddenInsight", "timelineProjection", "narrativeResponse"]
                }
            }
        });

        const isBlackSwan = Math.random() < 0.1;

        const prompt = `
Simulation State: ${JSON.stringify(simulationState)}

History:
${decisionHistory}

User Action: "${userAction}"

${isBlackSwan ? "Inject a BLACK SWAN event." : ""}

Return consequences.
`;

        console.log("===== DECISION HISTORY =====");
        console.log(decisionHistory);

        // -----------------------------
        // AI CALL
        // -----------------------------
        const result = await model.generateContent(prompt);
        const responseData = JSON.parse(result.response.text());

        // -----------------------------
        // POST-CHECK + CLAMP
        // -----------------------------
        let newCapital =
            simulationState.resource_capital +
            responseData.immediateDelta.capitalDelta;

        let newTrust =
            simulationState.resource_trust +
            responseData.immediateDelta.trustDelta;

        newCapital = Math.max(0, newCapital);
        newTrust = Math.max(0, newTrust);

        const isGameOver = newCapital === 0 || newTrust === 0;

        // -----------------------------
        // LOGS
        // -----------------------------
        await addDecisionLog(simId, actorId, 'USER_DECISION', userAction, nextTurn, {});

        await addDecisionLog(
            simId,
            null,
            isBlackSwan ? 'BLACK_SWAN' : 'AI_CONSEQUENCE',
            responseData.narrativeResponse,
            nextTurn,
            responseData
        );

        if (isGameOver) {
            await addDecisionLog(
                simId,
                null,
                "GAME_OVER",
                newCapital === 0
                    ? "Simulation ended due to bankruptcy."
                    : "Simulation ended due to loss of trust.",
                nextTurn,
                {}
            );
        }

        // -----------------------------
        // UPDATE STATE
        // -----------------------------
        await updateSimulationResources(simId, newCapital, newTrust);

        // -----------------------------
        // FINAL RESPONSE (FIXED)
        // -----------------------------
        res.json({
            success: true,
            consequence: responseData,
            state: {
                capital: newCapital,
                trust: newTrust
            },
            gameOver: isGameOver
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Consequence generation failed' });
    }
});

// -------------------------------------------------------------
// AI: Post Mortem
// -------------------------------------------------------------
app.get('/api/ai/post-mortem/:simId', async (req: Request, res: Response) => {
    try {
        const simId = req.params.id as string;

        const simState = await getSimulation(simId);
        const rawLogs = await getDecisionLogs(simId);

        const decisionHistory = rawLogs.map((log: any) => log.content).join('\n');

        const model = genAI.getGenerativeModel({
            model: 'gemini-1.5-flash',
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: SchemaType.OBJECT,
                    properties: {
                        finalAssessment: { type: SchemaType.STRING },
                        expectationVsReality: {
                            type: SchemaType.ARRAY,
                            items: { type: SchemaType.STRING }
                        },
                        missingCollaborators: {
                            type: SchemaType.ARRAY,
                            items: { type: SchemaType.STRING }
                        }
                    },
                    required: ["finalAssessment", "expectationVsReality", "missingCollaborators"]
                }
            }
        });

        const result = await model.generateContent(
            `Analyze this simulation:\n${decisionHistory}`
        );

        const responseData = JSON.parse(result.response.text());

        await addDecisionLog(simId, null, 'POST_MORTEM', responseData.finalAssessment, 999, responseData);

        res.json({ success: true, report: responseData });

    } catch (error) {
        res.status(500).json({ error: 'Post-mortem failed' });
    }
});

// -------------------------------------------------------------
app.listen(port, () => {
    console.log(`🚀 Server running on http://localhost:${port}`);
});
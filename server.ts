/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import { PRESEEDED_FOODS } from "./src/data";

dotenv.config();

const app = express();
app.use(express.json());

const PORT = 3000;

// Initialize Gemini SDK with custom User-Agent for AI Studio Build telemetry
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// JSON Schema definition for Google GenAI responseSchema
const foodNutritionProperties = {
  name: {
    type: Type.STRING,
    description: "Specific food name in this language"
  },
  calories: {
    type: Type.INTEGER,
    description: "Calories per 100g or serving"
  },
  protein: {
    type: Type.NUMBER,
    description: "Protein in grams per 100g or serving"
  },
  carbs: {
    type: Type.NUMBER,
    description: "Carbohydrates in grams per 100g or serving"
  },
  fat: {
    type: Type.NUMBER,
    description: "Fat in grams per 100g or serving"
  },
  fiber: {
    type: Type.NUMBER,
    description: "Fiber in grams per 100g or serving"
  },
  micronutrients: {
    type: Type.OBJECT,
    properties: {
      iron: { type: Type.STRING, description: "Amount of iron (e.g. '1.5mg') or 'N/A'" },
      calcium: { type: Type.STRING, description: "Amount of calcium (e.g. '20mg') or 'N/A'" },
      sodium: { type: Type.STRING, description: "Amount of sodium (e.g. '150mg') or 'N/A'" },
      potassium: { type: Type.STRING, description: "Amount of potassium (e.g. '300mg') or 'N/A'" }
    },
    required: ["iron", "calcium", "sodium", "potassium"]
  },
  fatProfile: {
    type: Type.OBJECT,
    properties: {
      ags: { type: Type.STRING, description: "Saturated fats/Acides gras saturés detail (e.g., '1.2g' or 'estimé')" },
      agmi: { type: Type.STRING, description: "Monounsaturated fats/Acides gras mono-insaturés detail (e.g., '2.5g' or 'estimé')" },
      agpi: { type: Type.STRING, description: "Polyunsaturated fats/Acides gras poly-insaturés detail (e.g., '0.8g' or 'estimé')" }
    },
    required: ["ags", "agmi", "agpi"]
  },
  minerals: {
    type: Type.OBJECT,
    properties: {
      calcium: { type: Type.STRING, description: "Calcium amount with suffix (e.g., '120mg' or 'estimé')" },
      iron: { type: Type.STRING, description: "Iron amount with suffix (e.g., '2.5mg' or 'estimé')" },
      magnesium: { type: Type.STRING, description: "Magnesium amount (e.g., '40mg' or 'estimé')" },
      potassium: { type: Type.STRING, description: "Potassium amount (e.g., '350mg' or 'estimé')" },
      sodium: { type: Type.STRING, description: "Sodium amount (e.g., '200mg' or 'estimé')" },
      zinc: { type: Type.STRING, description: "Zinc amount (e.g., '1.1mg' or 'estimé')" },
      phosphorus: { type: Type.STRING, description: "Phosphorus amount (e.g., '120mg' or 'estimé')" }
    },
    required: ["calcium", "iron", "magnesium", "potassium", "sodium", "zinc", "phosphorus"]
  },
  servingSize: {
    type: Type.STRING,
    description: "Serving size described in this language (e.g., '100g' or '1 piece / حبة 100غ')"
  },
  notes: {
    type: Type.STRING,
    description: "Must be an empty string. NEVER generate any text in this field."
  },
  source: {
    type: Type.STRING,
    description: "USDA / FAO / Traditional Composition Database Estimate"
  },
  confidence: {
    type: Type.STRING,
    description: "High, Medium, or Estimated based on clinical certainty",
    enum: ["High", "Medium", "Estimated"]
  }
};

const foodNutritionRequired = [
  "name",
  "calories",
  "protein",
  "carbs",
  "fat",
  "fiber",
  "micronutrients",
  "fatProfile",
  "minerals",
  "servingSize",
  "source",
  "confidence"
];

// --- API Endpoints ---

// 1. Fetch pre-seeded food list for lookups/autocomplete
app.get("/api/foods", (req, res) => {
  res.json(PRESEEDED_FOODS);
});

// 2. Perform clinical food/meal composition lookup
app.post("/api/analyze-food", async (req, res) => {
  try {
    const { query, lang = "fr" } = req.body;
    if (!query || typeof query !== "string") {
      return res.status(400).json({ error: "Query parameters are required" });
    }

    const cleanQuery = query.trim().toLowerCase();

    // Try finding exact or partial records in our Pre-seeded Database first
    const localMatch = PRESEEDED_FOODS.find(
      (f) =>
        f.id === cleanQuery ||
        f.nutrition.en.name.toLowerCase().includes(cleanQuery) ||
        f.nutrition.fr.name.toLowerCase().includes(cleanQuery) ||
        f.nutrition.ar.name.toLowerCase().includes(cleanQuery)
    );

    if (localMatch) {
      const enrichedNutrition: any = JSON.parse(JSON.stringify(localMatch.nutrition));
      
      const getLocalMeasures = (id: string) => {
        switch (id) {
          case "couscous":
            return {
              fatProfile: { ags: "0.8g", agmi: "1.4g", agpi: "1.6g" },
              minerals: { calcium: "18mg", iron: "0.9mg", magnesium: "22mg (estimé)", potassium: "195mg", sodium: "280mg", zinc: "0.7mg (estimé)", phosphorus: "155mg (estimé)" }
            };
          case "rechta":
            return {
              fatProfile: { ags: "1.1g", agmi: "1.6g", agpi: "1.5g" },
              minerals: { calcium: "15mg", iron: "1.1mg", magnesium: "19mg (estimé)", potassium: "140mg", sodium: "310mg", zinc: "0.6mg (estimé)", phosphorus: "115mg (estimé)" }
            };
          case "chakhchoukha":
            return {
              fatProfile: { ags: "1.4g", agmi: "2.2g", agpi: "2.2g" },
              minerals: { calcium: "22mg", iron: "1.6mg", magnesium: "24mg (estimé)", potassium: "245mg", sodium: "410mg", zinc: "0.9mg (estimé)", phosphorus: "165mg (estimé)" }
            };
          case "chorba":
            return {
              fatProfile: { ags: "0.6g", agmi: "0.9g", agpi: "1.0g" },
              minerals: { calcium: "24mg", iron: "1.4mg", magnesium: "30mg (estimé)", potassium: "180mg", sodium: "350mg", zinc: "0.8mg (estimé)", phosphorus: "90mg (estimé)" }
            };
          case "berkoukes":
            return {
              fatProfile: { ags: "0.7g", agmi: "1.0g", agpi: "1.1g" },
              minerals: { calcium: "20mg", iron: "1.2mg", magnesium: "26mg (estimé)", potassium: "165mg", sodium: "390mg", zinc: "0.8mg (estimé)", phosphorus: "110mg (estimé)" }
            };
          case "mahjouba":
            return {
              fatProfile: { ags: "1.2g", agmi: "4.8g", agpi: "2.5g" },
              minerals: { calcium: "28mg", iron: "1.5mg", magnesium: "21mg (estimé)", potassium: "155mg", sodium: "460mg", zinc: "0.5mg (estimé)", phosphorus: "95mg (estimé)" }
            };
          case "baghrir":
            return {
              fatProfile: { ags: "0.3g", agmi: "0.6g", agpi: "0.6g" },
              minerals: { calcium: "14mg", iron: "1.0mg", magnesium: "15mg (estimé)", potassium: "90mg", sodium: "220mg", zinc: "0.4mg (estimé)", phosphorus: "80mg (estimé)" }
            };
          case "rfiss":
            return {
              fatProfile: { ags: "3.5g", agmi: "3.2g", agpi: "2.1g" },
              minerals: { calcium: "25mg", iron: "1.2mg", magnesium: "28mg (estimé)", potassium: "140mg", sodium: "180mg", zinc: "0.8mg (estimé)", phosphorus: "125mg (estimé)" }
            };
          case "chicken_breast":
            return {
              fatProfile: { ags: "1.0g", agmi: "1.2g", agpi: "0.8g" },
              minerals: { calcium: "15mg", iron: "1.0mg", magnesium: "28mg (estimé)", potassium: "256mg", sodium: "74mg", zinc: "1.0mg (estimé)", phosphorus: "228mg (estimé)" }
            };
          case "banana":
            return {
              fatProfile: { ags: "0.1g", agmi: "0.0g", agpi: "0.1g" },
              minerals: { calcium: "5mg", iron: "0.3mg", magnesium: "27mg (estimé)", potassium: "358mg", sodium: "1mg", zinc: "0.2mg (estimé)", phosphorus: "22mg (estimé)" }
            };
          case "egg":
            return {
              fatProfile: { ags: "3.3g", agmi: "4.1g", agpi: "1.4g" },
              minerals: { calcium: "56mg", iron: "1.2mg", magnesium: "12mg (estimé)", potassium: "126mg", sodium: "124mg", zinc: "1.1mg (estimé)", phosphorus: "172mg (estimé)" }
            };
          case "olive_oil":
            return {
              fatProfile: { ags: "13.8g", agmi: "73.0g", agpi: "10.5g" },
              minerals: { calcium: "1mg", iron: "0.1mg", magnesium: "0mg (estimé)", potassium: "1mg", sodium: "2mg", zinc: "0mg (estimé)", phosphorus: "0mg (estimé)" }
            };
          default:
            return {
              fatProfile: { ags: "1.0g (estimé)", agmi: "1.5g (estimé)", agpi: "1.0g (estimé)" },
              minerals: { calcium: "20mg (estimé)", iron: "1.0mg (estimé)", magnesium: "15mg (estimé)", potassium: "150mg (estimé)", sodium: "100mg (estimé)", zinc: "0.5mg (estimé)", phosphorus: "90mg (estimé)" }
            };
        }
      };

      for (const k of ["en", "fr", "ar"]) {
        const localLangData = (localMatch.nutrition as any)[k];
        if (localLangData.fatProfile && localLangData.minerals) {
          enrichedNutrition[k].fatProfile = localLangData.fatProfile;
          enrichedNutrition[k].minerals = localLangData.minerals;
        } else {
          const measures = getLocalMeasures(localMatch.id);
          const localizedMeasures = (langCode: string) => {
            const replaceEstimated = (val: string) => {
              if (langCode === "ar") {
                return val.replace(" (estimé)", " (مقدّر)").replace(" (estimated)", " (مقدّر)");
              }
              if (langCode === "en") {
                return val.replace(" (estimé)", " (estimated)").replace(" (مقدّر)", " (estimated)");
              }
              return val;
            };

            return {
              fatProfile: {
                ags: replaceEstimated(measures.fatProfile.ags),
                agmi: replaceEstimated(measures.fatProfile.agmi),
                agpi: replaceEstimated(measures.fatProfile.agpi)
              },
              minerals: {
                calcium: replaceEstimated(measures.minerals.calcium),
                iron: replaceEstimated(measures.minerals.iron),
                magnesium: replaceEstimated(measures.minerals.magnesium),
                potassium: replaceEstimated(measures.minerals.potassium),
                sodium: replaceEstimated(measures.minerals.sodium),
                zinc: replaceEstimated(measures.minerals.zinc),
                phosphorus: replaceEstimated((measures.minerals as any).phosphorus || "120mg (estimé)")
              }
            };
          };
          const m = localizedMeasures(k);
          enrichedNutrition[k].fatProfile = m.fatProfile;
          enrichedNutrition[k].minerals = m.minerals;
        }
      }

      return res.json({
        ...enrichedNutrition,
        isLocal: true,
        category: localMatch.category,
        isTraditional: localMatch.isTraditional
      });
    }

    // Call server-side Gemini 3.5 Flash to compute and structure nutritional composition
    const prompt = `You are an elite Clinical Nutritionist and Food Composition Engine.
Assess the food query: "${query}" (could be a raw food, packaged food, or traditional Algerian dish like couscous, rechta, etc.).
Break down the ingredients if it represents a complex dish, estimate precise nutritional numbers, and return an accurate, clinically sound result.

The user has chosen "${lang}" as their preferred language.
YOU MUST ENSURE THAT ALL BLOCKS ARE LOCALIZED ACCORDING TO CRITICAL LANGUAGE BOUNDARY RULES:
- In the "en" block, output ONLY English. Do not mix with French or Arabic words. No dual notations.
- In the "fr" block, output ONLY French. Do not mix with English or Arabic words. No dual notations.
- In the "ar" block, output ONLY Arabic. Do not mix with English or French words. No dual notations.
Ensure there is absolutely NO cross-language mixing or word repetition in any fields (such as 'Couscous / كسكسي'). Maintain a highly professional, academic, dietician, clinical and scientific tone. Avoid any informal or hype words.

You MUST include a detailed Fat Profile under 'fatProfile' containing:
- ags: AGS (Acides Gras Saturés / Saturated Fat) in grams (e.g. '1.2g' or 'estimé')
- agmi: AGMI (Acides Gras Mono-insaturés / Monounsaturated Fat) in grams (e.g. '2.5g' or 'estimé')
- agpi: AGPI (Acides Gras Poly-insaturés / Polyunsaturated Fat) in grams (e.g. '0.8g' or 'estimé')
If direct values are unavailable, perform a scientific estimation and mark it accordingly.

You MUST include a Minerals block under 'minerals' containing (estimate and format with 'estimated' or 'estimé' or 'مقدّر' if exact measures are missing):
- calcium: Calcium (Ca) amount (e.g., '15mg' or 'estimé')
- iron: Iron (Fe) amount (e.g., '1.2mg' or 'estimé')
- magnesium: Magnesium (Mg) amount (e.g., '25mg' or 'estimé')
- potassium: Potassium (K) amount (e.g., '195mg' or 'estimé')
- sodium: Sodium (Na) amount (e.g., '280mg' or 'estimé')
- zinc: Zinc (Zn) amount (e.g., '0.7mg' or 'estimé')
- phosphorus: Phosphorus (P) amount (e.g., '120mg' or 'estimé')

Strictly respond with a single, structured JSON element following the SCHEMA.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        systemInstruction: "You are an elite Clinical Nutritionist and food composition scientist. You provide precise, highly accurate estimated macros, fiber, fat profile (AGS, AGMI, AGPI), and minerals (calcium, iron, magnesium, potassium, sodium, zinc, phosphorus) in a highly professional clinical/scientific tone with NO cross-language mixing.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            en: {
              type: Type.OBJECT,
              properties: foodNutritionProperties,
              required: foodNutritionRequired
            },
            fr: {
              type: Type.OBJECT,
              properties: foodNutritionProperties,
              required: foodNutritionRequired
            },
            ar: {
              type: Type.OBJECT,
              properties: foodNutritionProperties,
              required: foodNutritionRequired
            }
          },
          required: ["en", "fr", "ar"]
        }
      }
    });

    const parsedData = JSON.parse(response.text?.trim() || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("Error analyzing food:", error);
    res.status(500).json({ error: "Failed to perform clinical analysis. Please verify your query formulation.", details: error.message });
  }
});

// 3. Compare two foods side-by-side
app.post("/api/compare-foods", async (req, res) => {
  try {
    const { foodA, foodB, lang = "fr" } = req.body;
    if (!foodA || !foodB) {
      return res.status(400).json({ error: "Please supply both food query terms for comparison" });
    }

    const prompt = `You are a clinical academic nutritionist. Analyze and compare Food A: "${foodA}" and Food B: "${foodB}" side-by-side.
Generate a structured JSON output representing the nutritional composition of both foods in English, French, and Arabic.

The user's preferred language is strictly: "${lang}".
Ensure the comparison analysis strictly follows pure single-language rules with NO language mixing:
- In "en" blocks (including name, scientific analysis), use clean English ONLY.
- In "fr" blocks (including name, scientific analysis), use clean French ONLY.
- In "ar" blocks (including name, scientific analysis), use clean Arabic ONLY.
Never mix languages or repeat translations in the same string. Maintain a highly professional and rigorous scientific/clinical tone.

Make sure both 'fatProfile' (ags, agmi, agpi) and 'minerals' (calcium, iron, magnesium, potassium, sodium, zinc, phosphorus) are fully computed or estimated for the foods.
Provide a professional, comparative, clinical analysis in all three languages. Write 2-3 scientific sentences detailing which food is healthier or the respective therapeutic situations in which one food should be preferred over the other (e.g., diabetics, hypertensives, athletes).
Identify which option represents the healthier profile overall: 'A', 'B', or 'Tie' (return this in 'healthierOption').`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        systemInstruction: "You are a clinical dietician comparing foods side by side. Provide highly rigorous nutritional data, detailed fat profiles, and minerals estimations with professional comparative feedback. Tone is strictly clinical and academic.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            foodA: {
              type: Type.OBJECT,
              properties: {
                en: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
                fr: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
                ar: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired }
              },
              required: ["en", "fr", "ar"]
            },
            foodB: {
              type: Type.OBJECT,
              properties: {
                en: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
                fr: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
                ar: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired }
              },
              required: ["en", "fr", "ar"]
            },
            comparisonAnalysis: {
              type: Type.OBJECT,
              properties: {
                en: { type: Type.STRING, description: "Comparative clinical analysis in English only" },
                fr: { type: Type.STRING, description: "Comparative clinical analysis in French only" },
                ar: { type: Type.STRING, description: "Comparative clinical analysis in Arabic only" }
              },
              required: ["en", "fr", "ar"]
            },
            healthierOption: {
              type: Type.STRING,
              enum: ["A", "B", "Tie"],
              description: "The clinically healthier option between A and B based on nutrition profiling"
            }
          },
          required: ["foodA", "foodB", "comparisonAnalysis", "healthierOption"]
        }
      }
    });

    const parsedData = JSON.parse(response.text?.trim() || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("Error comparing foods:", error);
    res.status(500).json({ error: "Failed to compare foods. Please try alternative queries.", details: error.message });
  }
});

// 4. Custom Recipe/Meal Analyzer
app.post("/api/analyze-recipe", async (req, res) => {
  try {
    const { recipeName, ingredients, servings, lang = "fr" } = req.body;
    if (!recipeName || !ingredients) {
      return res.status(400).json({ error: "Recipe name and ingredients are required" });
    }

    const portionCount = Math.max(1, parseInt(servings) || 1);

    const prompt = `You are a clinical chef and nutritional scientist. Look at this custom recipe:
Recipe Name: "${recipeName}"
Ingredients list:
"${ingredients}"
Number of portions: ${portionCount}

Perform an ingredient-by-ingredient weight and macronutrient estimation. 
Divide the total calculated ingredients' nutrition by exactly ${portionCount} to find the nutritional values PER PORTION.
Then, output the final per-serving FoodNutrition schema translated perfectly in English, French, and Arabic.

The user's preferred language is strictly: "${lang}".
Ensure names and estimates inside the output strictly respect pure single-language rules with NO language mixing:
- In "en" blocks, use English ONLY. No Arabic or French words.
- In "fr" blocks, use French ONLY. No Arabic or English words.
- In "ar" blocks, use Arabic ONLY. No English or French words.
Never mix languages or repeat translations in the same string. Tone is strictly clinical/scientific.

In 'fatProfile', compute or estimate: AGS, AGMI, AGPI.
In 'minerals', compute or estimate: calcium, iron, magnesium, potassium, sodium, zinc, phosphorus.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        systemInstruction: "You analyze home-cooked recipes, break them down into realistic weights, compute total macro & micronutritional content, divide by the proposed portions, and output high-precision per-portion metrics with detailed fat profile and minerals in a strictly professional academic tone.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            en: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
            fr: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired },
            ar: { type: Type.OBJECT, properties: foodNutritionProperties, required: foodNutritionRequired }
          },
          required: ["en", "fr", "ar"]
        }
      }
    });

    const parsedData = JSON.parse(response.text?.trim() || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("Error analyzing recipe:", error);
    res.status(500).json({ error: "Failed to analyze recipe. Please check details and retry.", details: error.message });
  }
});

// 5. "What can I cook today?" AI ingredient-based recipe chef
app.post("/api/cook-today", async (req, res) => {
  try {
    const { ingredients, lang = "fr" } = req.body;
    if (!ingredients || !Array.isArray(ingredients) || ingredients.length === 0) {
      return res.status(400).json({ error: "Please specify at least one ingredient" });
    }

    const recipeDetailProperties = {
      name: { type: Type.STRING, description: "Traditional or healthy Algerian dish name" },
      description: { type: Type.STRING, description: "A highly medical of why this is healthy" },
      ingredients: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Exact localized list of ingredients with estimated weight metrics" },
      steps: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Localized preparation guidelines" },
      prepTime: { type: Type.STRING, description: "Time e.g., '35 mins'" },
      servingSize: { type: Type.STRING, description: "Serving yield e.g., '1 portion / 1 bowl'" },
      nutrition: {
        type: Type.OBJECT,
        properties: foodNutritionProperties,
        required: foodNutritionRequired
      }
    };

    const prompt = `You are a culinary doctor, Michelin-starred chef, and Algerian Food Heritage representative.
Analyze these available ingredients: ${ingredients.join(", ")}.
Design up to 2 traditional Algerian recipes (e.g. Chorba Frik, Mahjouba, Karantika, or healthy variations) or healthy meals that can be made using these key items. You may assume common kitchen pantry ingredients (salt, pepper, spices, olive oil, water) are available.

The user's language preference is strictly: "${lang}".
You MUST execute perfect language isolation in the blocks with zero mixed strings:
- In "en" blocks, use English only. No French/Arabic words.
- In "fr" blocks, use French only. No English/Arabic words.
- In "ar" blocks, use Arabic only. No English/French words.

For each recipe, calculate realistic estimated weights of ingredients, then compute the net nutritional values (Macros, Fiber, Lipid Profile AGS, AGMI, AGPI, and element Minerals calcium, iron, magnesium, potassium, sodium, zinc, phosphorus) PER SERVING.
Strictly respond with the following JSON schema representation: Array of recipes.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        systemInstruction: "You are an Algerian culinary scientist and clinical dietitian. You generate authentic, delicious local recipes using supplied ingredients and construct clinically accurate macro/lipid/mineral charts.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recipes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  en: { type: Type.OBJECT, properties: recipeDetailProperties, required: ["name", "description", "ingredients", "steps", "prepTime", "servingSize", "nutrition"] },
                  fr: { type: Type.OBJECT, properties: recipeDetailProperties, required: ["name", "description", "ingredients", "steps", "prepTime", "servingSize", "nutrition"] },
                  ar: { type: Type.OBJECT, properties: recipeDetailProperties, required: ["name", "description", "ingredients", "steps", "prepTime", "servingSize", "nutrition"] }
                },
                required: ["en", "fr", "ar"]
              }
            }
          },
          required: ["recipes"]
        }
      }
    });

    const parsedData = JSON.parse(response.text?.trim() || "{}");
    res.json(parsedData);
  } catch (error: any) {
    console.error("Error generating recipes:", error);
    res.status(500).json({ error: "Failed to compile custom AI recipes based on available ingredients.", details: error.message });
  }
});

// --- Vite Middleware Setup ---
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Clinical Nutrition Dev Server running on port ${PORT}`);
  });
}

startServer();

import { GoogleGenerativeAI } from '@google/generative-ai';
import dotenv from 'dotenv';

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });

/**
 * Estimates calories from meal text using Gemini API.
 * @param {string} mealText - The description of the meal.
 * @returns {Promise<Object|string|null>} - The estimated calories object, 'QUOTA_EXCEEDED' string, or null if failed.
 */
export async function estimateCalories(mealText) {
  const prompt = `
    Analyze the following meal description and estimate the calories for each item.
    Return the result ONLY in valid JSON format.
    
    Meal description: "${mealText}"
    
    The JSON object MUST have the following structure:
    {
      "items": [
        {
          "name": "string (food item name)",
          "grams": number (estimated weight in grams),
          "calories": number (estimated calories for this item)
        }
      ],
      "total_calories": number (sum of all items calories),
      "confidence": number (a value between 0 and 1 representing your confidence in the estimate)
    }
    
    If you cannot analyze the food, return an empty object or something that indicates failure, but still in valid JSON.
    Ensure all numbers are realistic based on standard nutritional data.
  `;

  try {
    const result = await model.generateContent(prompt);
    const response = await result.response;
    let text = response.text();
    
    // Clean up markdown code blocks if present
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    
    const data = JSON.parse(text);
    
    // Validation
    if (validateEstimation(data)) {
      return data;
    } else {
      console.error('Invalid JSON structure from Gemini:', data);
      return null;
    }
  } catch (error) {
    if (error.status === 429 || (error.message && error.message.includes('429'))) {
      console.error('Gemini API Quota Exceeded (429)');
      return 'QUOTA_EXCEEDED';
    }
    if (error.status === 503 || (error.message && error.message.includes('503'))) {
      console.error('Gemini API Service Unavailable (503)');
      return 'SERVICE_BUSY';
    }
    console.error('Error calling Gemini API:', error);
    return null;
  }
}

function validateEstimation(data) {
  return (
    data &&
    Array.isArray(data.items) &&
    data.items.length > 0 && // Обов'язково має бути хоча б один продукт
    typeof data.total_calories === 'number' &&
    typeof data.confidence === 'number' &&
    data.confidence > 0.1 && // Мінімальний поріг впевненості
    data.items.every(item => 
      typeof item.name === 'string' && 
      typeof item.grams === 'number' && 
      typeof item.calories === 'number'
    )
  );
}

/**
 * Generates meal ideas based on goal and calorie target using Gemini API.
 * @param {string} goal - 'lose', 'maintain', or 'gain'
 * @param {number} targetCalories - Recommended daily calories
 * @returns {Promise<string[]>} - Array of 3 meal ideas or fallback ideas
 */
export async function getMealIdeas(goal, targetCalories) {
  const goalDescriptions = {
    lose: 'СХУДНЕННЯ (дефіцит калорій). Фокус на обʼємних, але низькокалорійних стравах, багатих на клітковину та білок.',
    maintain: 'ПІДТРИМКА ВАГИ. Баланс білків, жирів та вуглеводів для стабільної енергії протягом дня.',
    gain: 'НАБІР МАСИ (профіцит калорій). Фокус на енергетично щільних стравах (корисні жири, складні вуглеводи, високий вміст білка). Страви мають бути поживними, але не занадто обʼємними.',
    none: 'ЗАГАЛЬНЕ ЗДОРОВЕ ХАРЧУВАННЯ. Різноманітні страви без специфічних обмежень чи цілей.'
  };

  const currentGoalDescription = goalDescriptions[goal] || goalDescriptions.none;

  const prompt = `
    Ти — професійний дієтолог. Твоє завдання: запропонувати 3 РІЗНОМАНІТНІ ідеї страв.
    
    КОНТЕКСТ:
    - Ціль користувача: ${currentGoalDescription}
    - Денна ціль калорій: ~${targetCalories.toFixed(0)} ккал.
    
    СУВОРІ ВИМОГИ ДО РІЗНОМАНІТНОСТІ:
    1. Якщо ціль "НАБІР МАСИ", страви МАЮТЬ бути калорійними (наприклад: паста з вершками, горіхові пасти, жирна риба, стейки, каші з сухофруктами та маслом).
    2. Уникай повторень. Якщо ти зазвичай радиш "вівсянку", зараз запропонуй "шакшуку", "кіноа з авокадо" або "кесаділью".
    3. Запропонуй страви з різних категорій: наприклад, одна страва — щільний сніданок, друга — ситний обід, третя — корисна вечеря.
    4. Використовуй цікаві інгредієнти: песто, хумус, моцарела, кедрові горіхи, батат, тунець тощо.
    
    ФОРМАТ ВІДПОВІДІ (тільки цей список):
    • [Назва страви] (~[ккал] ккал): [Смачний опис на 1 речення]
    • [Назва страви] (~[ккал] ккал): [Смачний опис на 1 речення]
    • [Назва страви] (~[ккал] ккал): [Смачний опис на 1 речення]
    
    Мова: українська. Без вступів.
  `;

  try {
    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text().trim();
    
    // Split into lines and take 3 ideas
    const ideas = text.split('\n').filter(line => line.trim().length > 0).slice(0, 3);
    
    if (ideas.length > 0) {
      return ideas;
    }
  } catch (error) {
    if (error.status === 429 || (error.message && error.message.includes('429'))) {
      console.error('Gemini API Quota Exceeded (429)');
      return 'QUOTA_EXCEEDED';
    }
    console.error('Error getting meal ideas from Gemini:', error);
  }

  // Fallback ideas if Gemini fails
  return [
    'Омлет з овочами та цільнозерновим хлібом',
    'Запечена куряча грудка з гречкою та салатом',
    'Сир з фруктами та горіхами'
  ];
}

import { Telegraf, Scenes, session, Markup } from 'telegraf';
import { calculateBMR, calculateTDEE, calculateRecommendedCalories } from './utils/calculations.js';
import { saveUser, getUser, addMeal, getTodayMeals, clearTodayMeals } from './database.js';
import { estimateCalories, getMealIdeas } from './utils/gemini.js';
import dotenv from 'dotenv';

dotenv.config();

const token = process.env.BOT_TOKEN;
if (!token) {
  throw new Error('BOT_TOKEN is not provided in .env file');
}

const mainMenu = Markup.keyboard([
  ['📝 Profile', '📋 Plan'],
  ['🍴 Add Meal', '📅 Today'],
  ['🗑️ Clear Today']
]).resize();

const profileWizard = new Scenes.WizardScene(
  'PROFILE_WIZARD',
  
  (ctx) => {
    ctx.reply('1️⃣ Введіть ваш вік (від 10 до 100):', Markup.removeKeyboard());
    return ctx.wizard.next();
  },
  
  (ctx) => {
    const age = parseInt(ctx.message.text);
    if (isNaN(age) || age < 10 || age > 100) {
      ctx.reply('❌ Будь ласка, введіть коректний вік (число від 10 до 100):');
      return;
    }
    ctx.wizard.state.age = age;
    ctx.reply('2️⃣ Введіть ваш зріст у см (від 100 до 250):');
    return ctx.wizard.next();
  },
  
  (ctx) => {
    const height = parseInt(ctx.message.text);
    if (isNaN(height) || height < 100 || height > 250) {
      ctx.reply('❌ Будь ласка, введіть коректний зріст (число від 100 до 250):');
      return;
    }
    ctx.wizard.state.height = height;
    ctx.reply('3️⃣ Введіть вашу вагу у кг (від 30 до 300):');
    return ctx.wizard.next();
  },
  
  (ctx) => {
    const weight = parseInt(ctx.message.text);
    if (isNaN(weight) || weight < 30 || weight > 300) {
      ctx.reply('❌ Будь ласка, введіть коректну вагу (число від 30 до 300):');
      return;
    }
    ctx.wizard.state.weight = weight;
    ctx.reply('4️⃣ Оберіть вашу стать:', Markup.keyboard([['male', 'female']]).oneTime().resize());
    return ctx.wizard.next();
  },
  
  (ctx) => {
    const sex = ctx.message.text.toLowerCase();
    if (sex !== 'male' && sex !== 'female') {
      ctx.reply('❌ Оберіть стать кнопкою (male / female):');
      return;
    }
    ctx.wizard.state.sex = sex;
    ctx.reply('5️⃣ Оберіть рівень активності:', Markup.keyboard([
      ['low', 'light'],
      ['medium', 'high']
    ]).oneTime().resize());
    return ctx.wizard.next();
  },
  
  (ctx) => {
    const activity = ctx.message.text.toLowerCase();
    const levels = ['low', 'light', 'medium', 'high'];
    if (!levels.includes(activity)) {
      ctx.reply('❌ Оберіть рівень активності кнопкою (low, light, medium, high):');
      return;
    }
    ctx.wizard.state.activity = activity;
    
    ctx.reply('6️⃣ Яка ваша ціль?', Markup.keyboard([
      ['🔻 Схуднення', '⚖️ Підтримка'],
      ['🔺 Набір маси', '⏭️ Пропустити']
    ]).oneTime().resize());
    return ctx.wizard.next();
  },

  (ctx) => {
    const goalMap = {
      '🔻 Схуднення': 'lose',
      '⚖️ Підтримка': 'maintain',
      '🔺 Набір маси': 'gain',
      '⏭️ Пропустити': null
    };
    
    const goal = goalMap[ctx.message.text];
    
    // Перевіряємо, чи введено саме один з варіантів (включаючи "Пропустити")
    if (goal === undefined && ctx.message.text !== '⏭️ Пропустити') {
      ctx.reply('❌ Оберіть ціль за допомогою кнопок:');
      return;
    }
    
    const finalGoal = ctx.message.text === '⏭️ Пропустити' ? null : goal;
    
    const { age, height, weight, sex, activity } = ctx.wizard.state;
    const bmr = calculateBMR(weight, height, age, sex);
    const tdee = calculateTDEE(bmr, activity);
    
    saveUser({
      telegram_id: ctx.from.id,
      age,
      height,
      weight,
      sex,
      activity_level: activity,
      goal: finalGoal,
      bmr,
      tdee
    });
    
    const goalDisplay = finalGoal ? ctx.message.text : 'Відсутня';

    ctx.reply(`✅ Профіль збережено!
    
📊 Ваш BMR: ${bmr.toFixed(2)} ккал
🔥 Ваш TDEE: ${tdee.toFixed(2)} ккал
🎯 Ціль: ${goalDisplay}`, mainMenu);
    
    return ctx.scene.leave();
  }
);

const addMealWizard = new Scenes.WizardScene(
  'ADD_MEAL_WIZARD',
  (ctx) => {
    ctx.reply('Що ви їли? (наприклад: "2 яйця та тост")');
    return ctx.wizard.next();
  },
  async (ctx) => {
    const mealText = ctx.message.text;
    if (!mealText) {
      ctx.reply('Будь ласка, напишіть, що ви їли.');
      return;
    }
    
    ctx.reply('⏳ Аналізую страву...');
    
    const estimation = await estimateCalories(mealText);
    
    if (estimation === 'QUOTA_EXCEEDED') {
      ctx.reply('⚠️ Перевищено ліміт запитів до AI. Будь ласка, зачекайте та спробуйте пізніше.');
      return ctx.scene.leave();
    }
    
    if (estimation === 'SERVICE_BUSY') {
      ctx.reply('☁️ Сервери AI зараз дуже завантажені. Спробуйте надіслати страву ще раз через 1-2 хвилини.');
      return ctx.scene.leave();
    }
    
    if (!estimation) {
      ctx.reply('❌ Не вдалося проаналізувати їжу. Спробуйте описати простіше.');
      return ctx.scene.leave();
    }
    
    ctx.wizard.state.mealText = mealText;
    ctx.wizard.state.estimation = estimation;
    
    let response = '🔍 Знайдено:\n\n';
    estimation.items.forEach(item => {
      response += `• ${item.name} (${item.grams}г) — ${item.calories} kcal\n`;
    });
    response += `\nВсього: ${estimation.total_calories} kcal\nConfidence: ${estimation.confidence.toFixed(2)}`;
    response += '\n\nБажаєте додати замітку? (напишіть замітку або "ні")';
    
    ctx.reply(response);
    return ctx.wizard.next();
  },
  (ctx) => {
    const notesText = ctx.message.text;
    const { mealText, estimation } = ctx.wizard.state;
    const finalNotes = (notesText.toLowerCase() === 'ні' || notesText.toLowerCase() === 'нет') ? null : notesText;
    
    addMeal(ctx.from.id, mealText, estimation.total_calories, finalNotes, JSON.stringify(estimation));
    ctx.reply('Прийом їжі збережено ✅');
    return ctx.scene.leave();
  }
);

const stage = new Scenes.Stage([profileWizard, addMealWizard]);

const bot = new Telegraf(token);

bot.use(session());
bot.use(stage.middleware());

bot.command('start', (ctx) => {
  ctx.reply(`Привіт! Я допоможу тобі порахувати калорії за допомогою AI. 🤖🥗

Ось що я вмію:
/set_profile - Налаштувати свій профіль
/my_profile - Переглянути свої дані
/plan - Ваш план та рекомендовані калорії
/add_meal - Додати прийом їжі (опишіть текстом)
/today - Список страв за сьогодні та підсумок
/clear_today - Очистити записи за сьогодні`, mainMenu);
});

bot.command('set_profile', (ctx) => {
  ctx.scene.enter('PROFILE_WIZARD');
});

bot.hears('📝 Profile', (ctx) => {
  ctx.scene.enter('PROFILE_WIZARD');
});

bot.command('add_meal', (ctx) => {
  ctx.scene.enter('ADD_MEAL_WIZARD');
});

bot.hears('🍴 Add Meal', (ctx) => {
  ctx.scene.enter('ADD_MEAL_WIZARD');
});

bot.command('my_profile', (ctx) => {
  const profile = getUser(ctx.from.id);
  if (!profile) {
    return ctx.reply('Профіль ще не налаштовано. Використовуйте /set_profile.');
  }
  
  const goalTextMap = {
    lose: 'Схуднення 🔻',
    maintain: 'Підтримка ⚖️',
    gain: 'Набір маси 🔺',
    none: 'Не вказано ⚪'
  };

  ctx.reply(`📝 Ваш профіль:
- Вік: ${profile.age}
- Зріст: ${profile.height} см
- Вага: ${profile.weight} кг
- Стать: ${profile.sex}
- Активність: ${profile.activity_level}
- Ціль: ${goalTextMap[profile.goal] || 'Не вказано'}
- BMR: ${profile.bmr.toFixed(2)} ккал
- TDEE: ${profile.tdee.toFixed(2)} ккал`);
});

const planHandler = async (ctx) => {
  const profile = getUser(ctx.from.id);
  if (!profile) {
    return ctx.reply('Спочатку заповніть профіль через /set_profile');
  }
  
  const recommendedCalories = calculateRecommendedCalories(profile.tdee, profile.goal);
  
  const goalTextMap = {
    lose: 'Схуднення',
    maintain: 'Підтримка ваги',
    gain: 'Набір маси',
    none: 'Відсутня'
  };

  const explanationMap = {
    lose: 'Це помірний дефіцит калорій для поступового зниження ваги.',
    maintain: 'Це кількість калорій для підтримки вашої поточної ваги.',
    gain: 'Це помірний профіцит калорій для здорового набору маси.',
    none: 'Ми рекомендуємо дотримуватися вашої норми TDEE для підтримки поточної ваги.'
  };

  ctx.reply('⏳ Завантажую ваш план та ідеї страв...');

  const mealIdeas = await getMealIdeas(profile.goal, recommendedCalories);
  
  if (mealIdeas === 'QUOTA_EXCEEDED') {
    return ctx.reply('⚠️ Ой! На сьогодні ліміт запитів до AI вичерпано. Бот відпочиває 😴\n\nБудь ласка, спробуйте ще раз завтра або через деякий час. Ваші розрахунки калорій все одно доступні вище!', {
      parse_mode: 'Markdown'
    });
  }
  
  let response = `🎯 Ціль: ${profile.goal ? goalTextMap[profile.goal] : 'Відсутня'}\n`;
  response += `🔥 Норма калорій: ${recommendedCalories.toFixed(0)} kcal / день\n\n`;
  response += `${profile.goal ? explanationMap[profile.goal] : explanationMap.none}\n\n`;
  
  response += `🥗 Ідеї страв:\n`;
  mealIdeas.forEach(idea => {
    response += `${idea}\n`;
  });
  
  response += `\n⚠️ _Примітка: це загальні рекомендації, а не медична порада._`;

  ctx.reply(response, { parse_mode: 'Markdown' });
};

bot.command('plan', planHandler);
bot.hears('📋 Plan', planHandler);

bot.command('today', (ctx) => {
  const meals = getTodayMeals(ctx.from.id);
  
  if (meals.length === 0) {
    return ctx.reply('Сьогодні ще немає записаних прийомів їжі.');
  }
  
  let totalCalories = 0;
  let response = '📅 Сьогодні ви зʼїли:\n\n';
  
  meals.forEach((meal, index) => {
    const time = new Date(meal.timestamp).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    response += `${index + 1}. 🍴 ${meal.raw_text} — ${meal.calories_estimated} kcal (${time})\n`;
    
    if (meal.ai_response_json) {
      try {
        const estimation = JSON.parse(meal.ai_response_json);
        estimation.items.forEach(item => {
          response += `   ▫️ ${item.name}: ${item.calories} kcal\n`;
        });
      } catch (e) {
        // Skip if JSON is invalid
      }
    }

    if (meal.notes) {
      response += `   📝 Замітка: ${meal.notes}\n`;
    }
    response += '\n';
    totalCalories += meal.calories_estimated;
  });
  
  const profile = getUser(ctx.from.id);
  response += `\n🔥 Разом за день: ${totalCalories.toFixed(0)} kcal`;
  
  if (profile) {
    const recommended = calculateRecommendedCalories(profile.tdee, profile.goal);
    const remaining = recommended - totalCalories;
    if (remaining > 0) {
      response += `\n✅ Залишилось до норми: ${remaining.toFixed(0)} kcal (ціль: ${recommended.toFixed(0)})`;
    } else {
      response += `\n⚠️ Ви перевищили норму на ${Math.abs(remaining).toFixed(0)} kcal (ціль: ${recommended.toFixed(0)})`;
    }
  }
  
  response += '\n\n_Примітка: це орієнтовна оцінка калорій._';
  
  ctx.reply(response, { parse_mode: 'Markdown' });
});

bot.hears('📅 Today', (ctx) => {
  const meals = getTodayMeals(ctx.from.id);
  
  if (meals.length === 0) {
    return ctx.reply('Сьогодні ще немає записаних прийомів їжі.');
  }
  
  let totalCalories = 0;
  let response = '📅 Сьогодні ви зʼїли:\n\n';
  
  meals.forEach((meal, index) => {
    const time = new Date(meal.timestamp).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    response += `${index + 1}. 🍴 ${meal.raw_text} — ${meal.calories_estimated} kcal (${time})\n`;
    
    if (meal.ai_response_json) {
      try {
        const estimation = JSON.parse(meal.ai_response_json);
        estimation.items.forEach(item => {
          response += `   ▫️ ${item.name}: ${item.calories} kcal\n`;
        });
      } catch (e) {
        // Skip if JSON is invalid
      }
    }

    if (meal.notes) {
      response += `   📝 Замітка: ${meal.notes}\n`;
    }
    response += '\n';
    totalCalories += meal.calories_estimated;
  });
  
  const profile = getUser(ctx.from.id);
  response += `\n🔥 Разом за день: ${totalCalories.toFixed(0)} kcal`;
  
  if (profile) {
    const recommended = calculateRecommendedCalories(profile.tdee, profile.goal);
    const remaining = recommended - totalCalories;
    if (remaining > 0) {
      response += `\n✅ Залишилось до норми: ${remaining.toFixed(0)} kcal (ціль: ${recommended.toFixed(0)})`;
    } else {
      response += `\n⚠️ Ви перевищили норму на ${Math.abs(remaining).toFixed(0)} kcal (ціль: ${recommended.toFixed(0)})`;
    }
  }
  
  response += '\n\n_Примітка: це орієнтовна оцінка калорій._';
  
  ctx.reply(response, { parse_mode: 'Markdown' });
});

bot.command('clear_today', (ctx) => {
  clearTodayMeals(ctx.from.id);
  ctx.reply('Записи за сьогодні успішно видалено 🗑️');
});

bot.hears('🗑️ Clear Today', (ctx) => {
  clearTodayMeals(ctx.from.id);
  ctx.reply('Записи за сьогодні успішно видалено 🗑️');
});

bot.launch().then(() => {
  console.log('Bot is running...');
});

// Enable graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));


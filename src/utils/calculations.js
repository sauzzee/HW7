/**
 * Calculates BMR using Mifflin-St Jeor formula.
 * @param {number} weight - Weight in kg
 * @param {number} height - Height in cm
 * @param {number} age - Age in years
 * @param {string} sex - 'male' or 'female'
 * @returns {number} BMR
 */
export function calculateBMR(weight, height, age, sex) {
  if (sex === 'male') {
    return 10 * weight + 6.25 * height - 5 * age + 5;
  } else {
    return 10 * weight + 6.25 * height - 5 * age - 161;
  }
}

/**
 * Calculates TDEE based on BMR and activity level.
 * @param {number} bmr - Basal Metabolic Rate
 * @param {string} activity - Activity level ('low', 'light', 'medium', 'high')
 * @returns {number} TDEE
 */
export function calculateTDEE(bmr, activity) {
  const activityMultipliers = {
    low: 1.2,
    light: 1.375,
    medium: 1.55,
    high: 1.725
  };
  
  const multiplier = activityMultipliers[activity] || 1.2;
  return bmr * multiplier;
}

/**
 * Calculates recommended calories based on TDEE and goal.
 * @param {number} tdee - Total Daily Energy Expenditure
 * @param {string} goal - 'lose', 'maintain', or 'gain'
 * @returns {number} Recommended calories
 */
export function calculateRecommendedCalories(tdee, goal) {
  const adjustments = {
    lose: -400,
    maintain: 0,
    gain: 300
  };
  
  const adjustment = adjustments[goal] || 0;
  return tdee + adjustment;
}

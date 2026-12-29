export function validCapacity(weekly, monthly) {
  const week = Number(weekly);
  const month = Number(monthly);
  return Number.isInteger(week) && week >= 1 && week <= 50
    && Number.isInteger(month) && month >= week && month <= 200;
}

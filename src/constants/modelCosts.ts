/**
 * Себестоимости моделей — единый источник для клиента и edge-функций.
 * Данные лежат в `supabase/functions/_shared/modelCosts.ts`; здесь реэкспорт,
 * чтобы клиентские импорты не менялись, а ai-proxy считал ту же нижнюю
 * границу цены, что и витрина.
 */
export * from '../../supabase/functions/_shared/modelCosts';

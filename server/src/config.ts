// The buyer's scale as reverse-engineered in the PRD (customer.json, update 14), trimmed to the mock taxonomy.
import { DEFAULT_FORMULAS, type BuyerConfig } from './scoring/types';

export const DEFAULT_BUYER_CONFIG: BuyerConfig = {
  scale: 40,
  rule: 3,
  line: { a: -15.4309, b: 83.2992 },
  ceiling: 40,
  fit_max_err: 4.7,
  loo_max_err: 6.0,
  formulas: DEFAULT_FORMULAS,
  targets: {
    l1: { 'Repair Services': 4.2, 'Clothing and Fashion': 2.0, 'Industrial Manufacturing': 7.3, 'Food and Beverage': 9.4, Home: 8.4, 'Retail and Consumer Goods': 6.3, 'Construction and Hardware': 7.3, 'Agriculture and Farming': 3.2, 'Creative Workshops': 2.1, 'Healthcare and Pharmacy': 3.1, 'Cleaning and Sanitation': 3.2, 'Automotive and Transport': 3.2, 'Hospitality': 3.1, 'Education and Training': 3.1, 'Laboratory / Scientific': 7.3 },
    l2: { 'Sewing Factory': 0.3, 'Electronics Repair': 0.3, 'Manufacturing Factory': 0.3, 'Handcraft Workshop': 0.4, 'Construction Site': 0.7, 'Home Kitchen': 0.7, 'Laundry Room': 1.0, 'Metal Fabrication Workshop': 1.0, 'Retail Store': 0.3, 'Grocery Store': 0.8, 'Phone Repair Shop': 1.0, 'Bakery': 0.6, 'Food Stall': 0.7, 'Pharmacy': 0.3 },
    skill: { 'Tool Use & Technical Manipulation': 6.6, 'Mechanical / Automotive Work': 7.4, 'Assembly & Installation': 5.6, 'Packing & Bagging': 5.1, 'Retail & Service Operations': 6.2, 'Clothing & Laundry': 5.2, 'Healthcare & Caregiving': 5.0, 'Dish Handling': 4.8, 'Agriculture & Farm Work': 0.0, 'Construction & Building': 6.9, 'Inventory & Stock Management': 5.2, 'Organization & Tidying': 4.7, 'Cleaning & Sanitation': 4.9, 'Electronics & Diagnostics': 7.0, 'Repair & Maintenance': 6.3, 'Food Preparation & Cooking': 8.1 },
    job: { 'Tailor / seamstress': 0.5, 'Food processing worker': 0.5, 'Machine operator': 0.4, 'Electronics technician': 0.4, 'Packaging operator': 0.4, 'Assembler': 0.4, 'Farmworker': 0.5, 'Mobile phone repair technician': 0.4, 'Construction laborer': 0.4, 'Cook': 0.4, 'Stock clerk': 0.5, 'Retail salesperson': 0.4, 'Housekeeper': 0.4, 'Cleaner': 0.5, 'Laundry worker': 0.5, 'Mechanic': 0.4, 'Handyman': 0.4, 'Potter': 0.4, 'Art framer': 0.4, 'Dishwasher': 0.4, 'Pharmacy technician': 0.4 },
  },
  caps: {
    env_max: 20, top5_max: 60, top10_max: 85, min_envs: 15,
    difficulty: { Easy: 0, Medium: 0, Hard: 100 },
    next_delivery: {
      l1: { 'Food and Beverage': 5.4, 'Industrial Manufacturing': 5.4, 'Repair Services': 5.4, 'Clothing and Fashion': 5.4 },
      l2: { 'Sewing Factory': 5.0, 'Manufacturing Factory': 5.0, 'Handcraft Workshop': 5.0, 'Construction Site': 5.0 },
      skill: { 'Tool Use & Technical Manipulation': 9.9, 'Assembly & Installation': 8.4, 'Agriculture & Farm Work': 5.0, 'Cleaning & Sanitation': 7.3 },
      job: { 'Tailor / seamstress': 5.0, Assembler: 5.0, Farmworker: 5.0, 'Food processing worker': 5.0 },
    },
  },
  ground_truth: [
    { label: 'Pilot', scored: '2026-08-18', client: 7.7, share: 0.2764 },
    { label: 'Set 1', scored: '2026-09-18', client: 6.7, share: 0.267 },
    { label: 'Batch 1', scored: '2026-10-02', client: 15.3, share: 0.3432 },
    { label: 'Batch 2', scored: '2026-10-08', client: 12.2, share: 0.3886 },
    { label: 'Submission 15 Oct', scored: '2026-10-16', client: 22.1, share: 0.4233 },
    { label: 'Batch 6', scored: '2026-11-03', client: 21.6, share: 0.4406 },
  ],
};

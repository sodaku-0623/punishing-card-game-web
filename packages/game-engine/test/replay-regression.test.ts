import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CardType, GameAction, GameEvent } from '@zhanshuang/shared';
import { DeckCardInput, validateDeck } from '@zhanshuang/game-rules';
import { GameEngine, MemoryCardDatabase, OFFICIAL_CARDS_DATA } from '../src/index.js';

const db = new MemoryCardDatabase(OFFICIAL_CARDS_DATA);

type DeckSpec = ReadonlyArray<readonly [string, number]>;

interface ReplayScenario {
  id: 'A' | 'B' | 'C';
  name: string;
  seed: number;
  checkpoints: number[];
  p1DeckSpec: DeckSpec;
  p2DeckSpec: DeckSpec;
  actions: GameAction[];
}

function expandAndValidateDeck(spec: DeckSpec, label: string): string[] {
  const deck: string[] = [];
  const inputs: DeckCardInput[] = [];
  for (const [cardNumber, count] of spec) {
    const def = db.getCard(cardNumber);
    if (!def) throw new Error(`未知卡牌编号: ${cardNumber}`);
    inputs.push({
      cardId: def.id,
      cardNumber: def.cardNumber,
      name: def.name,
      signalOrb: def.signalOrb,
      count,
    });
    for (let i = 0; i < count; i++) deck.push(cardNumber);
  }
  const validation = validateDeck(inputs);
  if (!validation.isValid) {
    throw new Error(`回放剧本卡组不合法 (${label}): ${validation.errors.join('; ')}`);
  }
  return deck;
}

const REPLAY_SCENARIOS: ReplayScenario[] = [
  {
    id: 'A',
    name: '剧本 A：ST06 vs ST04 调度、协战、阻挡与伤害充能全流程',
    seed: 4100,
    checkpoints: [10, 30, 35, 41],
    p1DeckSpec: [['ST06-001', 4], ['ST06-002', 4], ['ST06-003', 4], ['ST06-005', 3], ['ST06-006', 4], ['ST06-007', 4], ['ST06-008', 4], ['ST06-009', 3], ['ST06-010', 4], ['ST06-011', 4], ['ST06-012', 4], ['ST06-013', 4], ['ST06-014', 4]],
    p2DeckSpec: [['ST04-001', 4], ['ST04-002', 2], ['ST04-003', 2], ['ST04-004', 4], ['ST04-005', 4], ['ST04-006', 4], ['ST04-007', 4], ['ST04-008', 4], ['ST04-009', 2], ['ST04-010', 4], ['ST04-011', 4], ['ST04-012', 4], ['ST04-013', 4], ['ST04-014', 4]],
    actions: [
      {"type":"RESOLVE_MULLIGAN","playerId":"p1","cardInstanceIdsToBottom":["card-22"]},
      {"type":"RESOLVE_MULLIGAN","playerId":"p2","cardInstanceIdsToBottom":["card-8"]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-40"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-14","targetSlotIndex":0},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-31"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-6","targetSlotIndex":0},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-76"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-52","targetSlotIndex":1},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-14","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p2","blockerCardId":"card-6"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-75"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-8","targetSlotIndex":0},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-16"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-86","targetSlotIndex":2},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-14","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p2"},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-52","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-71"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-79","targetSlotIndex":1},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-8","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-91"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-47","targetSlotIndex":3},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-14","targetType":"PLAYER"},
      {"type":"PERFORM_ASSIST","playerId":"p1","hostRoleCardId":"card-47","partnerCardId":"card-52"},
      {"type":"DECLARE_BLOCK","playerId":"p2"},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-86","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-7-1","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-7-2","selectedIds":[]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-5"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-1","targetSlotIndex":2},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-8","targetType":"PLAYER"},
      {"type":"PERFORM_ASSIST","playerId":"p1","hostRoleCardId":"card-47","partnerCardId":"card-86"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST06_008_RUSH-8-3","selectedIds":[]},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-79","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-63","targetSlotIndex":3},
      {"type":"EQUIP_ITEM","playerId":"p2","equipmentCardId":"card-63","targetRoleCardId":"card-8"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
    ],
  },
  {
    id: 'B',
    name: '剧本 B：跨弹升变、装备、起动、非战术瞬时、自选费用与结束阶段瞬时窗',
    seed: 5103,
    checkpoints: [12, 49, 88, 108],
    p1DeckSpec: [['BP03-054', 4], ['BP03-052', 4], ['BP03-053', 4], ['BP03-050', 2], ['BP03-047', 2], ['ST04-005', 4], ['ST04-007', 4], ['BP01-073', 4], ['ST04-010', 4], ['BP01-007', 4], ['ST04-004', 2], ['ST04-012', 4], ['ST04-013', 4], ['ST04-014', 4]],
    p2DeckSpec: [['ST05-005', 4], ['ST05-004', 4], ['ST05-006', 4], ['ST05-007', 4], ['ST05-008', 4], ['ST05-010', 4], ['BP01-008', 4], ['ST02-005', 4], ['BP01-036', 4], ['BP01-007', 2], ['ST05-011', 4], ['ST05-012', 4], ['ST05-013', 4]],
    actions: [
      {"type":"RESOLVE_MULLIGAN","playerId":"p1","cardInstanceIdsToBottom":["card-91"]},
      {"type":"RESOLVE_MULLIGAN","playerId":"p2","cardInstanceIdsToBottom":["card-68"]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-62"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-92"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-69","targetSlotIndex":0,"costCardInstanceIds":["card-31","card-14"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-72"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-67"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-93","targetSlotIndex":1,"costCardInstanceIds":["card-31","card-14"]},
      {"type":"EQUIP_ITEM","playerId":"p2","equipmentCardId":"card-93","targetRoleCardId":"card-69"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-69","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-4-1","selectedIds":[]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"USE_INSTANT","playerId":"p2","cardInstanceId":"card-33","costCardInstanceIds":["card-92"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_010_MODE-4-2","selectedIds":["mode_draw"]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-39"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-18","targetSlotIndex":0,"costCardInstanceIds":["card-70","card-32","card-62"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-60"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-81","targetSlotIndex":1,"costCardInstanceIds":["card-31","card-14","card-92"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-69","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-6-3","selectedIds":[]},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-3","targetSlotIndex":2,"costCardInstanceIds":["card-67","card-60"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-21"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-79","isAscension":true,"targetAscensionCardId":"card-18","costCardInstanceIds":["card-70","card-32","card-62"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-38"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-77","targetSlotIndex":3,"costCardInstanceIds":["card-31","card-14","card-92"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_005_PLACE_ORB-8-4","selectedIds":[]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-25","targetSlotIndex":4,"costCardInstanceIds":["card-67","card-60","card-38"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-69","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-8-5","selectedIds":[]},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-81","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-3","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-76"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-34"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-69","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-10-6","selectedIds":[]},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-10-7","selectedIds":["opt_erosion_minus_1"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-81","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-3","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-10-8","selectedIds":["opt_draw_1"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-10-9","selectedIds":["opt_erosion_minus_1"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-25","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-10-10","selectedIds":["card-9"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-end-discard-11-11","selectedIds":["card-83"]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-68"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-69","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-12-12","selectedIds":[]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-81","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-3","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-25","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-12-13","selectedIds":["card-66","card-41","card-50","card-55"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-end-discard-13-14","selectedIds":["card-85","card-28"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"ACTIVATE_ABILITY","playerId":"p2","sourceCardId":"card-69","abilityIndex":0},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-tap-discard-cost-14-15","selectedIds":["card-13"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST05_007_PICK-14-16","selectedIds":["card-41"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-81","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-3","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-14-17","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-14-18","selectedIds":[]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-25","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-14-19","selectedIds":["opt_erosion_minus_1"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-14-20","selectedIds":["card-78","card-100"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-59","targetSlotIndex":1,"costCardInstanceIds":["card-1","card-46","card-70"]},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-61","isAscension":true,"targetAscensionCardId":"card-59","costCardInstanceIds":["card-32","card-62","card-72"]},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-73","targetSlotIndex":2,"costCardInstanceIds":["card-39","card-21","card-76"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-discard-cost-15-21","selectedIds":[]},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-79","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"USE_INSTANT","playerId":"p1","cardInstanceId":"card-21"},
    ],
  },
  {
    id: 'C',
    name: '剧本 C：高复杂度交火、三消信号球、牌组刷新与多触发器选序直至终局',
    seed: 6101,
    checkpoints: [3, 60, 112, 157],
    p1DeckSpec: [['ST05-002', 4], ['ST05-003', 4], ['ST05-004', 4], ['ST05-005', 4], ['ST05-006', 4], ['ST05-007', 4], ['ST05-008', 4], ['ST05-010', 2], ['BP03-061', 4], ['BP03-062', 4], ['ST05-011', 4], ['ST05-012', 4], ['ST05-013', 4]],
    p2DeckSpec: [['ST01-002', 4], ['ST01-003', 4], ['ST01-004', 4], ['ST01-005', 4], ['ST01-006', 4], ['ST01-007', 4], ['ST01-008', 4], ['ST01-010', 4], ['ST01-001', 2], ['ST01-009', 4], ['ST01-012', 4], ['ST01-013', 4], ['ST01-014', 4]],
    actions: [
      {"type":"RESOLVE_MULLIGAN","playerId":"p1","cardInstanceIdsToBottom":[]},
      {"type":"RESOLVE_MULLIGAN","playerId":"p2","cardInstanceIdsToBottom":[]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-32"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-94","targetSlotIndex":0},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_DISCARD-1-1","selectedIds":["card-62"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-35"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-52"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-24"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-57","targetSlotIndex":0},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST05_005_PLACE_ORB-2-2","selectedIds":[]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-16"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-37","targetSlotIndex":1},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-36"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-3-3","selectedIds":["card-55"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-3-4","selectedIds":["card-71","card-5","card-6","card-15"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-84"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-35","card-52","card-84"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-20"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-57"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-59"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-2","targetSlotIndex":0},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-58","targetEquipRoleId":"card-2"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-91"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-49"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-8"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p1","orbCardInstanceIds":["card-91","card-49","card-8"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-46"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-55","targetSlotIndex":2},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_002_MILL-5-5","selectedIds":["opt_yes"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-63"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-70"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-20","card-63","card-70"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-60"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-95"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-80"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-5-6","selectedIds":["card-77"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-5-7","selectedIds":["card-33","card-54","card-40","card-50"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-37","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-13"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-10","targetSlotIndex":0},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-79","targetEquipRoleId":"card-10"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-11"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-98","targetSlotIndex":3},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_DISCARD-7-8","selectedIds":["card-28"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-77","targetSlotIndex":4},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_DISCARD-7-9","selectedIds":["card-29"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-67"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-60","card-95","card-67"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-37","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-55","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-10"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-7-10","selectedIds":["card-43","card-64"]},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p1","cardInstanceId":"card-17"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-72","targetSlotIndex":0},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"CHARGE_COST_FROM_HAND","playerId":"p2","cardInstanceId":"card-44"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-3"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-9-11","selectedIds":["card-94"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-37","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-72"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-55","targetType":"PLAYER"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-98","targetType":"PLAYER"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-71"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-9-12","selectedIds":["card-94"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-5"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-9-13","selectedIds":["card-86","card-81","card-45","card-90","card-96"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-93","targetSlotIndex":1},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-68","targetSlotIndex":2},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-72","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-10-14","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-10-15","selectedIds":[]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-10-16","selectedIds":["opt_erosion_minus_1"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-54"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-11-17","selectedIds":["card-94"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-50"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-11-18","selectedIds":["card-28"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-11-19","selectedIds":["card-71","card-52","card-70","card-36"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-93"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-11-20","selectedIds":["opt_draw_1"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-37","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1","blockerCardId":"card-68"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-55","targetType":"PLAYER"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-98","targetType":"PLAYER"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-31"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-11-21","selectedIds":["card-94"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-11-22","selectedIds":["card-41","card-61","card-56","card-26","card-92","card-6"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-22","targetSlotIndex":1},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-trigger-order-12-trig-12-252_trig-12-253","selectedIds":["trig-12-252"]},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-88","targetEquipRoleId":"card-72"},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-72","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-12-23","selectedIds":[]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-12-24","selectedIds":["opt_draw_1"]},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-97"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p1","orbCardInstanceIds":["card-83","card-66","card-97"]},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-68","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-60"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-5","card-95","card-60"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-35"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-63"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-94","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-80"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-13-25","selectedIds":["card-81"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-13-26","selectedIds":["card-54","card-20","card-69","card-64"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-37","targetType":"PLAYER"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-55","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-13-27","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-13-28","selectedIds":[]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-13-29","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-13-30","selectedIds":[]},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-35","card-63","card-67"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-84"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-71"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-13-31","selectedIds":["card-94"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-52"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-70"},
      {"type":"ELIMINATE_3_ORBS","playerId":"p2","orbCardInstanceIds":["card-84","card-52","card-70"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-36"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-13-32","selectedIds":["card-64"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-13-33","selectedIds":["card-20","card-69"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-54"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_009_BUFF-13-34","selectedIds":["card-94"]},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-20"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-69"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-13-35","selectedIds":["card-92"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-13-36","selectedIds":["card-54","card-80","card-41","card-50"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-98","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p2","cardInstanceId":"card-36"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-PRESET_ST01_010_PICK-13-37","selectedIds":["card-61"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-DSL_ORDER_MOVE_ST01-010-13-38","selectedIds":["card-63","card-5","card-52","card-71"]},
      {"type":"DECLARE_ATTACK","playerId":"p2","attackerCardId":"card-77","targetType":"PLAYER"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"DECLARE_BLOCK","playerId":"p1"},
      {"type":"PASS_ACTION_TIMING","playerId":"p2"},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-end-discard-13-39","selectedIds":["card-15","card-40","card-28","card-45","card-43","card-29","card-34","card-90"]},
      {"type":"PASS_ACTION_TIMING","playerId":"p1"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-65","targetSlotIndex":3},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST05_005_PLACE_ORB-14-40","selectedIds":[]},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-30","targetEquipRoleId":"card-22"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-12"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-99"},
      {"type":"PLAY_CARD","playerId":"p1","cardInstanceId":"card-89","targetSlotIndex":4},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-72","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-14-41","selectedIds":[]},
      {"type":"DECLARE_ATTACK","playerId":"p1","attackerCardId":"card-22","targetType":"PLAYER"},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-PRESET_ST05_008_PLACE_ORB-14-42","selectedIds":[]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p1","pendingChoiceId":"choice-effect-14-43","selectedIds":["opt_draw_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-14-44","selectedIds":["opt_dp_plus_1"]},
      {"type":"SELECT_CHOICE_OPTION","playerId":"p2","pendingChoiceId":"choice-effect-14-45","selectedIds":[]},
    ],
  },
];

describe('真实对局确定性回放与断点快照恢复回归测试 (Replay Regression)', () => {
  beforeEach(() => {
    // 固定创建时间戳以排除双独立实例跨毫秒导致的 createdAt 1ms 漂移
    vi.useFakeTimers();
    vi.setSystemTime(1700000000000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  for (const scenario of REPLAY_SCENARIOS) {
    it(`${scenario.name} (seed=${scenario.seed}, steps=${scenario.actions.length})`, () => {
      const p1Deck = expandAndValidateDeck(scenario.p1DeckSpec, `${scenario.id}-p1`);
      const p2Deck = expandAndValidateDeck(scenario.p2DeckSpec, `${scenario.id}-p2`);

      // 1. 100% 确定性双实例全量重演校验
      const engineA = new GameEngine(
        `replay-${scenario.id}`,
        { playerId: 'p1', deckCardNumbers: p1Deck },
        { playerId: 'p2', deckCardNumbers: p2Deck },
        scenario.seed,
        db,
        { skipMulligan: false }
      );
      const engineB = new GameEngine(
        `replay-${scenario.id}`,
        { playerId: 'p1', deckCardNumbers: p1Deck },
        { playerId: 'p2', deckCardNumbers: p2Deck },
        scenario.seed,
        db,
        { skipMulligan: false }
      );

      expect(JSON.stringify(engineA.getState())).toBe(JSON.stringify(engineB.getState()));
      expect(JSON.stringify(engineA.getEvents())).toBe(JSON.stringify(engineB.getEvents()));

      const checkpointEngines = new Map<number, GameEngine>();
      const checkpointSet = new Set(scenario.checkpoints);
      const observedChoiceEffectTypes = new Set<string>();
      let endPhaseInstantExecuted = false;
      let nonTacticsInstantExecuted = false;

      for (let i = 0; i < scenario.actions.length; i++) {
        const action = scenario.actions[i]!;
        const preTimingKind = engineA.getState().timingWindow?.kind;
        if (engineA.getState().currentPendingChoice?.effectType) {
          observedChoiceEffectTypes.add(engineA.getState().currentPendingChoice!.effectType!);
        }

        const resA = engineA.dispatchAction(action);
        const resB = engineB.dispatchAction(action);
        expect(resA.success, `engineA 第 ${i} 步 (${action.type}) 失败: ${resA.error}`).toBe(true);
        expect(resB.success, `engineB 第 ${i} 步 (${action.type}) 失败: ${resB.error}`).toBe(true);

        if (action.type === 'USE_INSTANT') {
          if (preTimingKind === 'END_PHASE') endPhaseInstantExecuted = true;
          if (action.cardInstanceId) {
            const card = engineA.getState().cards[action.cardInstanceId];
            const def = card ? db.getCard(card.cardNumber) : undefined;
            if (def && def.cardType !== CardType.TACTICS) {
              nonTacticsInstantExecuted = true;
            }
          }
        }

        // 每步之后全状态与全事件序列必须完全一致
        expect(JSON.stringify(engineA.getState())).toBe(JSON.stringify(engineB.getState()));
        expect(engineA.getEvents().length).toBe(engineB.getEvents().length);
        expect(JSON.stringify(engineA.getEvents())).toBe(JSON.stringify(engineB.getEvents()));

        // 在中途多检查点导出快照并立即恢复为独立引擎实例
        if (checkpointSet.has(i)) {
          const snap = engineA.toSnapshot();
          const resumed = GameEngine.fromSnapshot(snap, db);
          checkpointEngines.set(i, resumed);
        }
      }

      // 2. 断点快照恢复重演一致性验证：所有检查点继续跑完剩余步骤必须与参考实例完全一致
      const refStateJson = JSON.stringify(engineA.getState());
      const refEventsJson = JSON.stringify(engineA.getEvents());
      const refPub1Json = JSON.stringify(engineA.getPublicState('p1'));
      const refPub2Json = JSON.stringify(engineA.getPublicState('p2'));

      for (const cp of scenario.checkpoints) {
        const resumed = checkpointEngines.get(cp);
        expect(resumed).toBeDefined();
        for (let i = cp + 1; i < scenario.actions.length; i++) {
          const res = resumed!.dispatchAction(scenario.actions[i]!);
          expect(res.success, `检查点 ${cp} 恢复后第 ${i} 步失败: ${res.error}`).toBe(true);
        }
        expect(JSON.stringify(resumed!.getState())).toBe(refStateJson);
        expect(JSON.stringify(resumed!.getEvents())).toBe(refEventsJson);
        expect(JSON.stringify(resumed!.getPublicState('p1'))).toBe(refPub1Json);
        expect(JSON.stringify(resumed!.getPublicState('p2'))).toBe(refPub2Json);
      }

      // 3. 核验各剧本的核心机制均已真实触发
      const finalEvents: GameEvent[] = engineA.getEvents();
      const finalState = engineA.getState();
      if (scenario.id === 'A') {
        expect(finalEvents.some((e) => e.type === 'MULLIGAN_COMPLETED' && e.bottomCount > 0)).toBe(true);
        expect(finalEvents.some((e) => e.type === 'ATTACK_CHARGE_PERFORMED')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'DAMAGE_CHARGE_PERFORMED')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'BLOCK_DECLARED' && e.isBlocked)).toBe(true);
        expect(finalEvents.some((e) => e.type === 'CARD_EQUIPPED')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'ABILITY_ACTIVATED' && e.abilityName.includes('【协战】'))).toBe(true);
        expect(finalState.turnNumber).toBeGreaterThanOrEqual(8);
      } else if (scenario.id === 'B') {
        expect(scenario.actions.some((a) => a.type === 'PLAY_CARD' && Boolean(a.costCardInstanceIds?.length))).toBe(true);
        expect(scenario.actions.some((a) => a.type === 'PLAY_CARD' && a.isAscension)).toBe(true);
        expect(scenario.actions.some((a) => a.type === 'EQUIP_ITEM')).toBe(true);
        expect(scenario.actions.some((a) => a.type === 'ACTIVATE_ABILITY')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'CARD_ASCENDED')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'CARD_EQUIPPED')).toBe(true);
        expect(nonTacticsInstantExecuted).toBe(true);
        expect(endPhaseInstantExecuted).toBe(true);
        expect(finalEvents.filter((e) => e.type === 'CHOICE_RESOLVED').length).toBeGreaterThanOrEqual(15);
        expect(finalState.turnNumber).toBeGreaterThanOrEqual(10);
      } else if (scenario.id === 'C') {
        expect(finalEvents.some((e) => e.type === 'ORBS_ELIMINATED')).toBe(true);
        expect(finalEvents.some((e) => e.type === 'DECK_REFRESHED' && e.newErosionCount > 0)).toBe(true);
        expect(observedChoiceEffectTypes.has('CHOOSE_TRIGGER_ORDER')).toBe(true);
        expect(finalState.status).toBe('FINISHED');
        expect(finalState.winnerId).toBe('p1');
        expect(finalState.players.p2!.erosionCount).toBe(7);
      }
    });
  }
});

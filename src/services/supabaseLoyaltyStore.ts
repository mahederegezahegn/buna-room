/**
 * Loyalty store backed by Supabase. Every write goes through a database function
 * (supabase/migrations/0001_loyalty.sql), so stamp codes and counts are checked on the server.
 *
 * Spins are NOT on the server yet: addStamps (bonus stamps from prizes) and recordSpin throw
 * until they get their own server functions.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AdminOverview, LoyaltyCustomer, LoyaltyStore } from './loyaltyStore';

const ACTIVE_PHONE_KEY = 'buna_room_active_phone_v1';

type CustomerRow = {
  phone: string;
  first_name: string;
  stamps: number;
  total_stamps_earned: number;
  free_drinks_redeemed: number;
  spins_completed: number;
  created_at: string;
  updated_at: string;
};

function toCustomer(r: CustomerRow): LoyaltyCustomer {
  return {
    phone: r.phone,
    firstName: r.first_name,
    stamps: r.stamps,
    totalStampsEarned: r.total_stamps_earned,
    freeDrinksRedeemed: r.free_drinks_redeemed,
    spinsCompleted: r.spins_completed,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'UNKNOWN');
}

export class SupabaseLoyaltyStore implements LoyaltyStore {
  constructor(private readonly db: SupabaseClient) {}

  async getCurrentPhone(): Promise<string | null> {
    return localStorage.getItem(ACTIVE_PHONE_KEY);
  }

  async setCurrentPhone(phone: string | null): Promise<void> {
    if (phone) localStorage.setItem(ACTIVE_PHONE_KEY, phone);
    else localStorage.removeItem(ACTIVE_PHONE_KEY);
  }

  async findByPhone(phone: string): Promise<LoyaltyCustomer | null> {
    const { data, error } = await this.db.rpc('get_customer', { p_phone: phone });
    if (error) fail(error);
    const rows = (data ?? []) as CustomerRow[];
    return rows[0] ? toCustomer(rows[0]) : null;
  }

  async createCustomer(phone: string, firstName: string): Promise<LoyaltyCustomer> {
    const { data, error } = await this.db.rpc('register_customer', { p_phone: phone, p_first_name: firstName });
    if (error) fail(error);
    await this.setCurrentPhone(phone);
    return toCustomer(data as CustomerRow);
  }

  async awardStamp(phone: string, code: string): Promise<LoyaltyCustomer> {
    const { data, error } = await this.db.rpc('award_stamp', { p_phone: phone, p_code: code });
    if (error) fail(error);
    return toCustomer(data as CustomerRow);
  }

  async fetchCurrentStampCode(): Promise<{ code: string; secondsLeft: number }> {
    const { data, error } = await this.db.rpc('current_stamp_code');
    if (error) fail(error);
    const row = data as { code: string; secondsLeft: number };
    return { code: row.code, secondsLeft: row.secondsLeft };
  }

  /** Customers cannot redeem themselves: staff do it from the admin page (REDEEM_AT_COUNTER). */
  async redeemFreeDrink(): Promise<LoyaltyCustomer> {
    throw new Error('REDEEM_AT_COUNTER');
  }

  async adminListCustomers(pin: string): Promise<LoyaltyCustomer[]> {
    const { data, error } = await this.db.rpc('admin_list_customers', { p_pin: pin });
    if (error) fail(error);
    return ((data ?? []) as CustomerRow[]).map(toCustomer);
  }

  async adminOverview(pin: string): Promise<AdminOverview> {
    const { data, error } = await this.db.rpc('admin_overview', { p_pin: pin });
    if (error) fail(error);
    const row = data as {
      customers: number;
      readyToRedeem: number;
      stampsGiven: number;
      freeDrinksRedeemed: number;
      stampsToday: number;
      recent: { phone: string; firstName: string; scannedAt: string }[];
    };
    return { ...row, recent: row.recent ?? [] };
  }

  async adminAddStamp(pin: string, phone: string): Promise<LoyaltyCustomer> {
    const { data, error } = await this.db.rpc('admin_add_stamp', { p_pin: pin, p_phone: phone });
    if (error) fail(error);
    return toCustomer(data as CustomerRow);
  }

  async adminRedeemFreeDrink(pin: string, phone: string): Promise<LoyaltyCustomer> {
    const { data, error } = await this.db.rpc('admin_redeem_free_drink', { p_pin: pin, p_phone: phone });
    if (error) fail(error);
    return toCustomer(data as CustomerRow);
  }

  async addStamps(): Promise<LoyaltyCustomer> {
    throw new Error('BONUS_STAMPS_NOT_ON_SERVER_YET');
  }

  async recordSpin(): Promise<LoyaltyCustomer> {
    throw new Error('SPINS_NOT_ON_SERVER_YET');
  }
}


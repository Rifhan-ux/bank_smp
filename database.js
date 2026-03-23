// database.js - ระบบจัดการฐานข้อมูล IndexedDB สำหรับ SMP BANK
// ไฟล์นี้แยกไว้เพื่อให้จัดการข้อมูลได้ง่าย

const DB_CONFIG = {
    name: 'SMPBankDB',
    version: 3,
    stores: {
        members: { keyPath: 'id', indexes: ['name', 'createdAt'] },
        debts: { keyPath: 'id', indexes: ['debtorId', 'creditorId', 'status', 'createdAt'] },
        payments: { keyPath: 'id', indexes: ['debtId', 'paidBy', 'paidTo', 'paidAt'] },
        paymentGroups: { keyPath: 'id', indexes: ['paidBy', 'paidAt', 'groupId'] }
    }
};

class SMPDatabase {
    constructor() {
        this.db = null;
        this.isReady = false;
    }

    // เปิดฐานข้อมูล
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_CONFIG.name, DB_CONFIG.version);
            
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                this.isReady = true;
                console.log('✅ ฐานข้อมูลพร้อมใช้งาน');
                resolve(this.db);
            };
            
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                
                // สร้าง members store
                if (!db.objectStoreNames.contains('members')) {
                    const memberStore = db.createObjectStore('members', { keyPath: 'id' });
                    memberStore.createIndex('name', 'name', { unique: false });
                    memberStore.createIndex('createdAt', 'createdAt', { unique: false });
                }
                
                // สร้าง debts store
                if (!db.objectStoreNames.contains('debts')) {
                    const debtStore = db.createObjectStore('debts', { keyPath: 'id' });
                    debtStore.createIndex('debtorId', 'debtorId', { unique: false });
                    debtStore.createIndex('creditorId', 'creditorId', { unique: false });
                    debtStore.createIndex('status', 'status', { unique: false });
                    debtStore.createIndex('createdAt', 'createdAt', { unique: false });
                    debtStore.createIndex('groupId', 'groupId', { unique: false });
                }
                
                // สร้าง payments store (ประวัติการจ่ายแยกรายการ)
                if (!db.objectStoreNames.contains('payments')) {
                    const paymentStore = db.createObjectStore('payments', { keyPath: 'id', autoIncrement: true });
                    paymentStore.createIndex('debtId', 'debtId', { unique: false });
                    paymentStore.createIndex('paidBy', 'paidBy', { unique: false });
                    paymentStore.createIndex('paidTo', 'paidTo', { unique: false });
                    paymentStore.createIndex('paidAt', 'paidAt', { unique: false });
                    paymentStore.createIndex('groupId', 'groupId', { unique: false });
                }
                
                // สร้าง paymentGroups store (ประวัติการจ่ายแบบกลุ่ม)
                if (!db.objectStoreNames.contains('paymentGroups')) {
                    const groupStore = db.createObjectStore('paymentGroups', { keyPath: 'id', autoIncrement: true });
                    groupStore.createIndex('paidBy', 'paidBy', { unique: false });
                    groupStore.createIndex('paidTo', 'paidTo', { unique: false });
                    groupStore.createIndex('paidAt', 'paidAt', { unique: false });
                    groupStore.createIndex('groupId', 'groupId', { unique: false });
                }
                
                console.log('📦 สร้างโครงสร้างฐานข้อมูลเรียบร้อย');
            };
        });
    }

    // ==================== MEMBER OPERATIONS ====================
    async getAllMembers() {
        return this._getAll('members');
    }

    async getMemberById(id) {
        return this._getById('members', id);
    }

    async addMember(member) {
        return this._put('members', member);
    }

    async updateMember(member) {
        return this._put('members', member);
    }

    async deleteMember(id) {
        return this._delete('members', id);
    }

    // ==================== DEBT OPERATIONS ====================
    async getAllDebts() {
        return this._getAll('debts');
    }

    async getDebtsByDebtor(debtorId) {
        return this._getByIndex('debts', 'debtorId', debtorId);
    }

    async getDebtsByCreditor(creditorId) {
        return this._getByIndex('debts', 'creditorId', creditorId);
    }

    async getDebtsByStatus(status) {
        return this._getByIndex('debts', 'status', status);
    }

    async getDebtById(id) {
        return this._getById('debts', id);
    }

    async addDebt(debt) {
        return this._put('debts', debt);
    }

    async updateDebt(debt) {
        return this._put('debts', debt);
    }

    async deleteDebt(id) {
        return this._delete('debts', id);
    }

    // จ่ายหนี้ทีละรายการ (Atomic)
    async paySingleDebt(debtId, slipImage, paidByMemberId) {
        const tx = this.db.transaction(['debts', 'payments'], 'readwrite');
        
        try {
            // 1. ดึงข้อมูลหนี้
            const debt = await this._getByIdInTx(tx, 'debts', debtId);
            if (!debt) throw new Error('ไม่พบรายการหนี้');
            if (debt.status !== 'confirmed') throw new Error('หนี้รายการนี้ไม่สามารถชำระได้');
            
            // 2. อัปเดตสถานะหนี้
            debt.status = 'paid';
            debt.paidAt = new Date().toISOString();
            debt.slipImage = slipImage;
            await this._putInTx(tx, 'debts', debt);
            
            // 3. บันทึกประวัติการจ่าย
            const payment = {
                debtId: debt.id,
                title: debt.title,
                amount: debt.amount,
                paidBy: paidByMemberId,
                paidTo: debt.creditorId,
                paidToName: debt.creditorName,
                slipImage: slipImage,
                paidAt: new Date().toISOString(),
                isGroup: false
            };
            await this._addInTx(tx, 'payments', payment);
            
            await this._commitTx(tx);
            return { success: true, message: 'ชำระเงินสำเร็จ', payment };
        } catch (error) {
            console.error('จ่ายหนี้ล้มเหลว:', error);
            throw error;
        }
    }

    // จ่ายหนี้ทั้งหมดตามเจ้าหนี้ (Atomic - จ่ายทั้งหมดหรือไม่จ่ายเลย)
    async payAllByCreditor(debtorId, creditorName, creditorId, slipImage, paidByMemberId) {
        const tx = this.db.transaction(['debts', 'payments', 'paymentGroups'], 'readwrite');
        const groupId = `group_${Date.now()}_${Math.random().toString(36)}`;
        
        try {
            // 1. ดึงหนี้ทั้งหมดที่ยังไม่ได้จ่ายของเจ้าหนี้คนนี้
            const debtsToPay = await this._getByIndexInTx(tx, 'debts', 'debtorId', debtorId);
            const targetDebts = debtsToPay.filter(d => 
                d.creditorName === creditorName && 
                d.creditorId === creditorId && 
                d.status === 'confirmed'
            );
            
            if (targetDebts.length === 0) {
                throw new Error('ไม่มีรายการหนี้ที่ต้องชำระ');
            }
            
            const totalAmount = targetDebts.reduce((sum, d) => sum + d.amount, 0);
            
            // 2. อัปเดตสถานะหนี้ทั้งหมด
            const updatedDebts = [];
            for (const debt of targetDebts) {
                debt.status = 'paid';
                debt.paidAt = new Date().toISOString();
                debt.slipImage = slipImage;
                debt.groupId = groupId;
                await this._putInTx(tx, 'debts', debt);
                updatedDebts.push(debt);
            }
            
            // 3. บันทึกประวัติการจ่ายแบบกลุ่ม
            const groupPayment = {
                groupId: groupId,
                paidBy: paidByMemberId,
                paidTo: creditorId,
                paidToName: creditorName,
                totalAmount: totalAmount,
                debtsCount: targetDebts.length,
                debts: targetDebts.map(d => ({ id: d.id, title: d.title, amount: d.amount })),
                slipImage: slipImage,
                paidAt: new Date().toISOString()
            };
            await this._addInTx(tx, 'paymentGroups', groupPayment);
            
            // 4. บันทึกประวัติแยกรายการ
            for (const debt of targetDebts) {
                const payment = {
                    debtId: debt.id,
                    title: debt.title,
                    amount: debt.amount,
                    paidBy: paidByMemberId,
                    paidTo: debt.creditorId,
                    paidToName: debt.creditorName,
                    slipImage: slipImage,
                    paidAt: new Date().toISOString(),
                    isGroup: true,
                    groupId: groupId
                };
                await this._addInTx(tx, 'payments', payment);
            }
            
            await this._commitTx(tx);
            return { 
                success: true, 
                message: `ชำระเงิน ${targetDebts.length} รายการ รวม ${totalAmount.toLocaleString()} บาท เรียบร้อย`,
                totalAmount,
                debtsCount: targetDebts.length,
                groupId
            };
        } catch (error) {
            console.error('จ่ายทั้งหมดล้มเหลว:', error);
            throw error;
        }
    }

    // ==================== PAYMENT HISTORY ====================
    async getAllPayments() {
        return this._getAll('payments');
    }

    async getPaymentGroups() {
        return this._getAll('paymentGroups');
    }

    async getPaymentsByDebtId(debtId) {
        return this._getByIndex('payments', 'debtId', debtId);
    }

    async getPaymentsByUser(memberId) {
        return this._getByIndex('payments', 'paidBy', memberId);
    }

    async getPaymentHistoryWithDetails() {
        const payments = await this.getAllPayments();
        const groups = await this.getPaymentGroups();
        return { payments, groups };
    }

    // ==================== STATISTICS ====================
    async getMemberSummary(memberId) {
        const debts = await this.getDebtsByDebtor(memberId);
        const pendingDebts = debts.filter(d => d.status === 'pending');
        const confirmedDebts = debts.filter(d => d.status === 'confirmed');
        const paidDebts = debts.filter(d => d.status === 'paid');
        const totalDebt = confirmedDebts.reduce((sum, d) => sum + d.amount, 0);
        
        const payments = await this.getPaymentsByUser(memberId);
        const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
        
        return {
            memberId,
            pendingCount: pendingDebts.length,
            confirmedCount: confirmedDebts.length,
            paidCount: paidDebts.length,
            totalDebt,
            totalPaid,
            debts: confirmedDebts
        };
    }

    async getAllMembersSummary() {
        const members = await this.getAllMembers();
        const summaries = [];
        for (const member of members) {
            const summary = await this.getMemberSummary(member.id);
            summaries.push({ ...member, ...summary });
        }
        return summaries;
    }

    // ==================== RESET & BACKUP ====================
    async exportAllData() {
        const members = await this.getAllMembers();
        const debts = await this.getAllDebts();
        const payments = await this.getAllPayments();
        const paymentGroups = await this.getPaymentGroups();
        
        return {
            exportDate: new Date().toISOString(),
            version: DB_CONFIG.version,
            members,
            debts,
            payments,
            paymentGroups
        };
    }

    async importData(data) {
        const tx = this.db.transaction(['members', 'debts', 'payments', 'paymentGroups'], 'readwrite');
        
        try {
            await this._clearStore(tx, 'members');
            await this._clearStore(tx, 'debts');
            await this._clearStore(tx, 'payments');
            await this._clearStore(tx, 'paymentGroups');
            
            for (const member of data.members || []) {
                await this._putInTx(tx, 'members', member);
            }
            for (const debt of data.debts || []) {
                await this._putInTx(tx, 'debts', debt);
            }
            for (const payment of data.payments || []) {
                await this._addInTx(tx, 'payments', payment);
            }
            for (const group of data.paymentGroups || []) {
                await this._addInTx(tx, 'paymentGroups', group);
            }
            
            await this._commitTx(tx);
            return { success: true, message: 'นำเข้าข้อมูลสำเร็จ' };
        } catch (error) {
            console.error('นำเข้าข้อมูลล้มเหลว:', error);
            throw error;
        }
    }

    async resetDatabase() {
        const tx = this.db.transaction(['members', 'debts', 'payments', 'paymentGroups'], 'readwrite');
        
        try {
            await this._clearStore(tx, 'members');
            await this._clearStore(tx, 'debts');
            await this._clearStore(tx, 'payments');
            await this._clearStore(tx, 'paymentGroups');
            await this._commitTx(tx);
            return { success: true, message: 'ล้างข้อมูลทั้งหมดเรียบร้อย' };
        } catch (error) {
            throw error;
        }
    }

    // ==================== PRIVATE METHODS ====================
    async _getAll(storeName) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    async _getById(storeName, id) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async _getByIndex(storeName, indexName, value) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const index = store.index(indexName);
            const request = index.getAll(value);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    async _put(storeName, data) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.put(data);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async _delete(storeName, id) {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // Transaction methods
    async _getByIdInTx(tx, storeName, id) {
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async _getByIndexInTx(tx, storeName, indexName, value) {
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            const index = store.index(indexName);
            const request = index.getAll(value);
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    async _putInTx(tx, storeName, data) {
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            const request = store.put(data);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async _addInTx(tx, storeName, data) {
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            const request = store.add(data);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async _clearStore(tx, storeName) {
        return new Promise((resolve, reject) => {
            const store = tx.objectStore(storeName);
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async _commitTx(tx) {
        return new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }
}

// สร้าง instance เดียวสำหรับใช้ทั่วทั้งแอป
const dbManager = new SMPDatabase();

// Export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SMPDatabase, dbManager };
}
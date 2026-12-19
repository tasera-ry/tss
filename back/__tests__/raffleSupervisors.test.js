const models = require('../models');
const { email } = require('../mailer.js');

jest.mock('../mailer.js', () => ({
    email: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../models', () => ({
    reservation: {
        read: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    schedule: {
        read: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    rangeSupervision: {
        read: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    range: {
        readAllRanges: jest.fn(),
    },
}));

const raffleController = require('../controllers/raffleSupervisors');
const raffleService = require('../services/raffleSupervisors');

describe('raffleSupervisors', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'error').mockImplementation(() => { });
        jest.spyOn(console, 'log').mockImplementation(() => { });
    });

    afterEach(() => {
        console.error.mockRestore();
        console.log.mockRestore();
    });

    describe('sendAssignedEmails()', () => {
        test('new shift -> sends assigned email only', () => {
            raffleController.sendAssignedEmails([
                {
                    associationId: 10,
                    previousAssociationId: null,
                    scheduleId: 101,
                    date: '2026-06-10',
                },
            ]);

            expect(email).toHaveBeenCalledTimes(1);
            expect(email).toHaveBeenCalledWith('assigned', 10, {
                scheduleId: 101,
                scheduleIds: [101],
                dates: ['10.6.2026'],
            });
        });

        test('same club re-raffled -> sends no email', () => {
            raffleController.sendAssignedEmails([
                {
                    associationId: 10,
                    previousAssociationId: 10,
                    scheduleId: 101,
                    date: '2026-06-10',
                },
            ]);

            expect(email).not.toHaveBeenCalled();
        });

        test('shift reassigned from A to B -> sends cancelled to A and assigned to B', () => {
            raffleController.sendAssignedEmails([
                {
                    associationId: 20,
                    previousAssociationId: 10,
                    scheduleId: 101,
                    date: '2026-06-10',
                },
            ]);

            expect(email).toHaveBeenCalledTimes(2);
            expect(email).toHaveBeenCalledWith('assigned', 20, {
                scheduleId: 101,
                scheduleIds: [101],
                dates: ['10.6.2026'],
            });
            expect(email).toHaveBeenCalledWith('cancelled', 10, {
                scheduleId: 101,
                scheduleIds: [101],
                dates: ['10.6.2026'],
            });
        });

        test('several dates for one club -> sends one email listing all dates sorted', () => {
            raffleController.sendAssignedEmails([
                {
                    associationId: 10,
                    previousAssociationId: null,
                    scheduleId: 102,
                    date: '2026-06-20',
                },
                {
                    associationId: 10,
                    previousAssociationId: null,
                    scheduleId: 101,
                    date: '2026-06-05',
                },
            ]);

            expect(email).toHaveBeenCalledTimes(1);
            expect(email).toHaveBeenCalledWith('assigned', 10, {
                scheduleId: 102,
                scheduleIds: [102, 101],
                dates: ['5.6.2026', '20.6.2026'],
            });
        });
    });

    describe('updateOrCreateScheduledRangeSupervision()', () => {
        test('returns previousAssociationId: null when creating a new supervision', async () => {
            models.schedule.read.mockResolvedValueOnce([]);
            models.schedule.create.mockResolvedValueOnce([{ id: 55 }]);

            const result = await raffleService.updateOrCreateScheduledRangeSupervision(
                1,
                '2026-06-10',
                10
            );

            expect(result).toEqual({
                scheduleId: 55,
                previousAssociationId: null,
            });
        });

        test('returns existing association_id as previousAssociationId when updating', async () => {
            models.schedule.read.mockResolvedValueOnce([
                { id: 55, association_id: 10, range_reservation_id: 1 },
            ]);
            models.schedule.update.mockResolvedValueOnce(1);

            const result = await raffleService.updateOrCreateScheduledRangeSupervision(
                1,
                '2026-06-10',
                20
            );

            expect(result).toEqual({
                scheduleId: 55,
                previousAssociationId: 10,
            });
        });
    });

    describe('set()', () => {
        test('continues and returns succeeded shifts even if one date fails', async () => {
            models.range.readAllRanges.mockResolvedValueOnce([{ id: 1 }]);
            models.reservation.read
                .mockRejectedValueOnce(new Error('DB failure on first date'))
                .mockResolvedValueOnce([]);
            models.reservation.create.mockResolvedValueOnce([{ id: 2 }]);
            models.schedule.read.mockResolvedValueOnce([]);
            models.schedule.create.mockResolvedValueOnce([{ id: 77 }]);
            models.rangeSupervision.read.mockResolvedValueOnce([]);
            models.rangeSupervision.create.mockResolvedValueOnce(1);

            const result = await raffleService.set([
                { association_id: 10, date: '2026-06-10' },
                { association_id: 20, date: '2026-06-11' },
            ]);

            expect(result).toEqual({
                assignedSupervisions: [
                    {
                        associationId: 20,
                        previousAssociationId: null,
                        scheduleId: 77,
                        date: '2026-06-11',
                    },
                ],
                failedDates: ['2026-06-10'],
            });
        });

        test('updates existing reservation/supervision and uses weekend hours on Sunday', async () => {
            models.range.readAllRanges.mockResolvedValueOnce([{ id: 1 }]);
            models.reservation.read.mockResolvedValueOnce([{ id: 9 }]);
            models.reservation.update.mockResolvedValueOnce(1);
            models.schedule.read.mockResolvedValueOnce([]);
            models.schedule.create.mockResolvedValueOnce([{ id: 88 }]);
            models.rangeSupervision.read.mockResolvedValueOnce([{ id: 3 }]);
            models.rangeSupervision.update.mockResolvedValueOnce(1);

            // 2026-06-14 is a Sunday
            const result = await raffleService.set([
                { association_id: 10, date: '2026-06-14' },
            ]);

            expect(models.reservation.update).toHaveBeenCalledWith(
                { id: 9 },
                { available: 'true' }
            );
            expect(models.schedule.create).toHaveBeenCalledWith({
                open: '10:00',
                close: '16:00',
                association_id: 10,
                range_reservation_id: 9,
            });
            expect(models.rangeSupervision.update).toHaveBeenCalled();
            expect(result).toEqual({
                assignedSupervisions: [
                    {
                        associationId: 10,
                        previousAssociationId: null,
                        scheduleId: 88,
                        date: '2026-06-14',
                    },
                ],
                failedDates: [],
            });
        });

        test('throws error when all raffle dates fail', async () => {
            models.range.readAllRanges.mockResolvedValueOnce([{ id: 1 }]);
            models.reservation.read.mockRejectedValueOnce(new Error('Total DB failure'));

            await expect(
                raffleService.set([{ association_id: 10, date: '2026-06-10' }])
            ).rejects.toThrow('Total DB failure');
        });
    });
});
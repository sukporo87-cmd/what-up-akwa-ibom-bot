// ============================================
// FILE: src/services/welcome-message.service.js
// Sends a one-time welcome message to new users
// 20+ hours after their last message, if not yet sent.
// ============================================

const pool = require('../config/database');
const { logger } = require('../utils/logger');

class WelcomeMessageService {
    /**
     * Find users eligible for the welcome message.
     * Criteria:
     *  - welcome_message_sent_at IS NULL  (one-time send)
     *  - last_active < NOW() - INTERVAL '20 hours'
     *  - Registered (have phone_number / full_name)
     */
    async findPendingUsers(limit = 50) {
        try {
            const result = await pool.query(`
                SELECT * FROM users
                WHERE welcome_message_sent_at IS NULL
                  AND last_active < NOW() - INTERVAL '20 hours'
                  AND full_name IS NOT NULL
                  AND username IS NOT NULL
                ORDER BY created_at ASC
                LIMIT $1
            `, [limit]);
            return result.rows;
        } catch (error) {
            logger.error('Error finding welcome-pending users:', error);
            return [];
        }
    }

    /**
     * Build the welcome message text.
     * channel: 'web' gets "tap in the game" wording (it arrives by email);
     * WhatsApp and Telegram get the keywords to type.
     */
    buildMessage(user, channel = null) {
        const web = channel === 'web';
        return `👋 Welcome, @${user.username}!\n\n` +
            `Thanks for joining *What's Up Trivia*, Nigeria's premier and most exciting trivia game with real-money prizes! 🎉\n\n` +
            `Here's what you can do:\n\n` +
            `🎮 *Classic Mode* (available daily)\n` +
            `Play 15-question rounds for prizes of up to *₦50,000*.\n` +
            (web ? `Tap *Play Classic* in the game to get started.\n\n` : `Type *PLAY* to get started.\n\n`) +
            `🏆 *Sponsored Tournaments*\n` +
            `Go for bigger prize pools in our weekly Friday tournaments and special sponsored events.\n` +
            (web ? `Tap *Tournaments* in the game to see what's on.\n\n` : `Type *TOURNAMENTS* to see what's on.\n\n`) +
            `⚔️ *Challenge a Friend*\n` +
            `Take on your friends with the same questions and see who comes out on top. You can even put up a prize for the winner.\n` +
            (web ? `Tap *Challenge a friend* in the game to send one.\n\n` : `Type *MENU* and choose *Challenge a Friend* to send one.\n\n`) +
            `🎁 *Invite Friends, Earn Free Games*\n` +
            `Every friend who signs up with your referral code gets a free Classic game to use within 24 hours, and for every 3 friends who join, you get a free Classic game too.\n` +
            (user.referral_code
                ? `Your referral code: *${user.referral_code}*\n` +
                  (web ? `You'll always find it in *My Stats*.\n\n` : `Type *REFER* anytime to see it and your invites.\n\n`)
                : (web ? `Your referral code is in *My Stats*.\n\n` : `Type *REFER* to get your code.\n\n`)) +
            `📺 *What's Up Trivia TV*\n` +
            `Play on the big screen, on your own or with the whole room using your phones. Now available on Android TV, Google TV and LG smart TVs.\n` +
            `To get it, open the web browser on your smart TV, go to *whatsuptrivia.com.ng*, select *WUT TV* and follow the steps to install it.\n\n` +
            `📣 *Stay Connected*\n` +
            `Follow us for tournament updates, giveaways, promotions, and more:\n\n` +
            `• Instagram: @whatsuptrivia\n` +
            `• X (Twitter): @whatsuptrivia\n` +
            `• Facebook: @whatsuptrivia\n\n` +
            (web ? '' : `📋 Type *MENU* anytime to see all available options.\n\n`) +
            `Good luck, and have fun playing! 🎯\n\n` +
            `*Team What's Up Trivia* 🚀`;
    }

    /**
     * Mark welcome as sent so the user is not re-targeted.
     */
    async markSent(userId) {
        try {
            await pool.query(`
                UPDATE users SET welcome_message_sent_at = NOW() WHERE id = $1
            `, [userId]);
        } catch (error) {
            logger.error(`Error marking welcome sent for user ${userId}:`, error);
        }
    }

    /**
     * Process one batch of pending welcome messages.
     * Returns count of messages successfully sent.
     */
    async processBatch() {
        const contact = require('./contact.service');
        const pending = await this.findPendingUsers(50);
        if (pending.length === 0) return 0;

        logger.info(`👋 Processing welcome messages for ${pending.length} pending user(s)...`);

        let sent = 0;
        for (const user of pending) {
            try {
                const result = await contact.send(user, {
                    text: this.buildMessage(user, contact.channelOf(user)),
                    subject: `Welcome to What's Up Trivia, @${user.username}`,
                    kind: 'transactional'   // onboarding, not marketing
                });

                if (result.sent) {
                    await this.markSent(user.id);
                    sent++;
                    logger.info(`👋 Welcome sent to user ${user.id} (@${user.username}) via ${result.channel}`);
                } else if (result.reason === 'no email on file') {
                    // Unreachable — mark done so we stop retrying every cycle
                    await this.markSent(user.id);
                    logger.warn(`👋 User ${user.id} unreachable (web, no email) — skipping`);
                } else {
                    logger.error(`👋 Welcome failed for user ${user.id}: ${result.reason}`);
                }
            } catch (error) {
                logger.error(`Error sending welcome to user ${user.id}:`, error.message);
            }
        }
        return sent;
    }
}

module.exports = new WelcomeMessageService();
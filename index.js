const { Client, GatewayIntentBits, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const config = require('./config.json');
const fs = require('fs');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration
  ]
});

const dataPath = './filterData.json';

let data = {
  customWords: {},
  excludeChannels: {},
  allowRoles: {},
  muteMinutes: {},
  specialMembers: {}
};

if (fs.existsSync(dataPath)) {
  data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  if (!data.specialMembers) data.specialMembers = {};
}

function saveData() {
  fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
}

const defaultBadWords = [
  '씨발', '시발', '병신', '지랄', '존나', '좆', '개새끼', '새끼',
  'ㅅㅂ', 'ㅂㅅ', 'ㅈㄴ', 'ㄱㅅㄲ', 'ㅅㄲ', 'ㅄ', 'ㅈㄹ',
  'fuck', 'shit', 'bitch', 'asshole', 'damn', 'bastard'
];

function containsBadWord(content, guildId) {
  const words = [...defaultBadWords, ...(data.customWords[guildId] || [])];
  let cleaned = content.toLowerCase().replace(/[^가-힣a-z0-9]/g, '').replace(/\s+/g, '');
  for (const word of words) {
    const cleanWord = word.toLowerCase().replace(/[^가-힣a-z0-9]/g, '');
    if (cleaned.includes(cleanWord)) return true;
  }
  return false;
}

client.once('ready', () => {
  console.log(`${client.user.tag} 로그인 완료!`);
});

// ==================== 메시지 필터 ====================
client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;

  const guildId = message.guild.id;
  const userId = message.author.id;

  const allowRoleIds = data.allowRoles[guildId] || [];
  const hasAllowRole = message.member.roles.cache.some(r => allowRoleIds.includes(r.id));
  const isAdmin = message.member.permissions.has(PermissionFlagsBits.Administrator) ||
                  message.member.roles.cache.some(r => r.name === config.adminRoleName);

  if (isAdmin || hasAllowRole) return;

  const excludeChannels = data.excludeChannels[guildId] || [];
  if (excludeChannels.includes(message.channel.id)) return;

  if (!containsBadWord(message.content, guildId)) return;

  try {
    await message.delete();

    let muteMin = data.muteMinutes[guildId] || config.defaultMuteMinutes || 10;

    if (data.specialMembers[guildId] && data.specialMembers[guildId][userId]) {
      muteMin = data.specialMembers[guildId][userId];
    }

    const muteMs = muteMin * 60 * 1000;

    try {
      await message.member.timeout(muteMs, '욕설 사용으로 자동 뮤트');
    } catch (err) {
      console.log('뮤트 실패:', err.message);
    }

    const hours = Math.floor(muteMin / 60);
    const mins = muteMin % 60;
    const timeText = hours > 0 ? `${hours}시간 \( {mins}분` : ` \){mins}분`;

    const warnEmbed = new EmbedBuilder()
      .setColor(0xFF0000)
      .setTitle('⚠️ 욕설 감지 + 자동 뮤트')
      .setDescription(`\( {message.author}님, 욕설이 감지되어 메시지가 삭제되고 ** \){timeText}** 동안 뮤트되었습니다.`)
      .setFooter({ text: '깨끗한 채팅 문화를 지켜주세요!' })
      .setTimestamp();

    const warnMsg = await message.channel.send({ embeds: [warnEmbed] });
    setTimeout(() => warnMsg.delete().catch(() => {}), 10000);

    const logChannel = message.guild.channels.cache.get(config.logChannelId);
    if (logChannel) {
      const logEmbed = new EmbedBuilder()
        .setColor(0xFF0000)
        .setTitle('🚫 욕설 필터 + 자동 뮤트')
        .addFields(
          { name: '사용자', value: `\( {message.author.tag} ( \){userId})`, inline: true },
          { name: '채널', value: `${message.channel}`, inline: true },
          { name: '뮤트 시간', value: timeText, inline: true },
          { name: '내용', value: `\`\`\`${message.content.slice(0, 900)}\`\`\`` }
        )
        .setTimestamp();
      logChannel.send({ embeds: [logEmbed] }).catch(() => {});
    }

  } catch (err) {
    console.error(err);
  }
});

// ==================== 관리자 명령어 ====================
client.on('messageCreate', async (message) => {
  if (!message.content.startsWith('!') || message.author.bot || !message.guild) return;

  if (!message.member.permissions.has(PermissionFlagsBits.Administrator) &&
      !message.member.roles.cache.some(r => r.name === config.adminRoleName)) {
    return;
  }

  const args = message.content.slice(1).trim().split(/ +/);
  const command = args.shift().toLowerCase();
  const guildId = message.guild.id;

  if (!data.customWords[guildId]) data.customWords[guildId] = [];
  if (!data.excludeChannels[guildId]) data.excludeChannels[guildId] = [];
  if (!data.allowRoles[guildId]) data.allowRoles[guildId] = [];
  if (!data.muteMinutes[guildId]) data.muteMinutes[guildId] = config.defaultMuteMinutes || 10;
  if (!data.specialMembers[guildId]) data.specialMembers[guildId] = {};

  // 특정 멤버 뮤트
  if (command === '멤버뮤트추가') {
    const user = message.mentions.users.first();
    const minutes = parseInt(args[1]);

    if (!user || isNaN(minutes) || minutes < 1) {
      return message.reply('사용법: `!멤버뮤트추가 @유저 600` (600분 = 10시간)');
    }

    data

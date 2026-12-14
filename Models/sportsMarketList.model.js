const mongoose = require("mongoose");
const SportMarketListSchema = new mongoose.Schema(
  {
    marketId: {
      type: String,
      default: null,
    },
    marketType: {
      type: String,
      default: null,
    },
    sportName: {
      type: String,
      default: null,
    },
    matchName: {
      type: String,
      default: null,
    },
    eventId: {
      type: String,
      default: null,
    },
    sportId: {
      type: Number,
      default: 0,
    },
    seriesId: {
      type: Number,
      default: 0,
    },
    matchDate: {
      type: String,
      default: null,
    },
    wonSelectionId: {
      type: String,
      default: "",
    },
    isDeclare: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      default: "UPCOMING",
    },
    notification: {
      type: String,
      default: "",
    },
    playStatus: {
      type: Boolean,
      default: true,
    },
    betDealy: {
      type: Number,
      default: 0,
    },
    maxBet: {
      type: Number,
      default: 0,
    },
    selectionIdData: {},
  },
  {
    timestamps: true,
  }
);

const SportMarketListModel = mongoose.model(
  "sportMarketList",
  SportMarketListSchema
);

// every betfair bet and the decision look a market up by marketId; the market sync works by eventId
const ensureIndexes = async () => {
  try {
    const existingIndexes = await SportMarketListModel.collection.indexes();
    const requiredIndexes = [{ marketId: 1 }, { eventId: 1 }];
    for (const key of requiredIndexes) {
      const exists = existingIndexes.some((existing) => JSON.stringify(existing.key) === JSON.stringify(key));
      if (!exists) {
        await SportMarketListModel.collection.createIndex(key);
        console.log(`Index created: sportMarketList ${JSON.stringify(key)}`);
      }
    }
  } catch (error) {
    console.error("Error ensuring sportMarketList indexes:", error.message);
  }
};
ensureIndexes();

module.exports = SportMarketListModel;

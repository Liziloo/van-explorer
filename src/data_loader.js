const fs = require('fs');
const path = require('path');

class DataLoader {
  constructor(filePath) {
    this.filePath = filePath;
  }

  loadData() {
    try {
      const rawData = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(rawData);
    } catch (error) {
      console.error(`Error loading data from ${this.filePath}:`, error);
      throw error;
    }
  }
}

module.exports = DataLoader;

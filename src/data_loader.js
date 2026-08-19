import { CONFIG } from './config.js';

class DataLoader {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async loadData() {
    try {
      const response = await fetch(this.filePath);
      const rawData = await response.text();
      return JSON.parse(rawData);
    } catch (error) {
      console.error(`Error loading data from ${this.filePath}:`, error);
      throw error;
    }
  }
}

export default DataLoader;

export default DataLoader;

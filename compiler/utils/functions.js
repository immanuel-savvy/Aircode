const is_directory = async (path, fs) => {
  try {
    const stats = await fs.stat(path);
    return stats.isDirectory();
  } catch (err) {
    console.error("Error checking if path is directory:", err.message);
    return false;
  }
};

export { is_directory };

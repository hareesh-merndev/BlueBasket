import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    label: { type: String, required: true },
    group: { type: String, required: true },
  },
  { timestamps: true },
);

export default mongoose.model('AdminPermission', schema);

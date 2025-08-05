const { S3Client, ListObjectsV2Command } = require("@aws-sdk/client-s3");

// Load environment variables
require('dotenv').config({ path: '.env.prod' });

const client = new S3Client({
  credentials: {
    accessKeyId: process.env.GS_AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.GS_AWS_SECRET_ACCESS_KEY,
  },
  region: process.env.GS_AWS_REGION,
});

async function testS3Connection() {
  try {
    console.log('Testing S3 connection...');
    console.log('Bucket:', process.env.GS_S3_BUCKET_NAME);
    console.log('Region:', process.env.GS_AWS_REGION);
    
    const listObjectsCmd = new ListObjectsV2Command({
      Bucket: process.env.GS_S3_BUCKET_NAME,
      Prefix: 'assets/',
      MaxKeys: 10,
    });
    
    const result = await client.send(listObjectsCmd);
    console.log('Found objects:', result.Contents?.length || 0);
    
    if (result.Contents && result.Contents.length > 0) {
      console.log('Files in assets folder:');
      result.Contents.forEach(item => {
        console.log('  -', item.Key, `(${item.Size} bytes)`);
      });
    } else {
      console.log('No files found in assets folder');
    }
    
  } catch (error) {
    console.error('Error connecting to S3:', error.message);
    console.error('Full error:', error);
  }
}

testS3Connection(); 
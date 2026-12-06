// Fixed SCM host for the existing local browser relay. No command-line
// executable/arguments, shell, remote service API, or legacy Agent replacement.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.ServiceProcess;
using System.Threading;
class BrowserRelayService : ServiceBase {
 const string NameValue="BYL-DC-BrowserRelay";
 const uint KILL_ON_JOB_CLOSE=0x2000;
 Process child; IntPtr job=IntPtr.Zero; volatile bool stopping,started;
 readonly ManualResetEventSlim ready=new ManualResetEventSlim(false);
 const string CertHash="4F836082D0E480DA12E1389753EC362ED6E700BB94F437D344C5451CD5CF0283";
 const string Thumb="01EA25A415F13255AE5FB083A4060EFD8D0B4221";
 const string CompanionHash="71C5890314A6B70BAAC250716E09B28D1B2F9C18D1179B521CEBECD01D5C2E06";
 [StructLayout(LayoutKind.Sequential)] struct Basic {
  public long PerProcessUserTimeLimit,PerJobUserTimeLimit;
  public uint LimitFlags;
  public UIntPtr MinimumWorkingSetSize,MaximumWorkingSetSize;
  public uint ActiveProcessLimit;
  public UIntPtr Affinity;
  public uint PriorityClass,SchedulingClass;
 }
 [StructLayout(LayoutKind.Sequential)] struct Counters {
  public ulong ReadOperationCount,WriteOperationCount,OtherOperationCount,ReadTransferCount,WriteTransferCount,OtherTransferCount;
 }
 [StructLayout(LayoutKind.Sequential)] struct Extended {
  public Basic BasicLimitInformation; public Counters IoInfo;
  public UIntPtr ProcessMemoryLimit,JobMemoryLimit,PeakProcessMemoryUsed,PeakJobMemoryUsed;
 }
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int info,ref Extended data,uint length);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
 BrowserRelayService(){ServiceName=NameValue;CanStop=true;AutoLog=false;}
 static void Identity(){
  if(Process.GetCurrentProcess().SessionId!=0)throw new Exception("SESSION_DENIED");
  var sid=(SecurityIdentifier)new NTAccount("NT SERVICE",NameValue).Translate(typeof(SecurityIdentifier));
  using(var identity=WindowsIdentity.GetCurrent()){
   // A dedicated virtual service account, not shared LocalService or SYSTEM.
   if(!identity.User.Equals(sid))throw new Exception("SERVICE_IDENTITY_DENIED");
  }
 }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct TrustFile {
  public uint cbStruct; [MarshalAs(UnmanagedType.LPWStr)] public string path; public IntPtr file,knownSubject;
 }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct TrustData {
  public uint cbStruct;public IntPtr policy,sip;public uint ui,revocation,choice;public IntPtr file;
  public uint stateAction;public IntPtr stateData;[MarshalAs(UnmanagedType.LPWStr)] public string url;
  public uint flags,context;public IntPtr signatureSettings;
 }
 [DllImport("wintrust.dll",ExactSpelling=true,SetLastError=true)]
 static extern int WinVerifyTrust(IntPtr hwnd,[MarshalAs(UnmanagedType.LPStruct)] Guid action,ref TrustData data);
 static string Sha(string file){using(var h=SHA256.Create())using(var f=File.OpenRead(file))return BitConverter.ToString(h.ComputeHash(f)).Replace("-","");}
 static void VerifyTrust(string file){
  var info=new TrustFile{cbStruct=(uint)Marshal.SizeOf(typeof(TrustFile)),path=file};
  IntPtr ptr=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(TrustFile)));
  try{Marshal.StructureToPtr(info,ptr,false);var data=new TrustData{cbStruct=(uint)Marshal.SizeOf(typeof(TrustData)),ui=2,choice=1,file=ptr};
   if(WinVerifyTrust(new IntPtr(-1),new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE"),ref data)!=0)throw new Exception("AUTHENTICODE_DENIED");
  }finally{Marshal.DestroyStructure(ptr,typeof(TrustFile));Marshal.FreeHGlobal(ptr);}
 }
 static void VerifySigned(string file){
  using(var c=new X509Certificate2(X509Certificate.CreateFromSignedFile(file))){if(c.Thumbprint!=Thumb)throw new Exception("PUBLISHER_DENIED");}
  VerifyTrust(file);
 }
 static void Pin(string root,string relative,string hash){string file=Path.Combine(root,relative);if((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0||Sha(file)!=hash)throw new Exception("SOURCE_PIN_DENIED");}
 static void VerifyStartup(string dir,string node){
  if(Sha(node)!="BA4E6D110E8C1592A1ECD390F6B05F3DA124B13871A5BE62B341A07A853C6C32")throw new Exception("NODE_HASH_DENIED");
  VerifyTrust(node);
  Pin(dir,"browser-relay-service-entry.mjs","324D2020D9E7161EE0E986CFD873B68BDB65E5EA1CD572C5C4384885BCFA1DB9");
  Pin(dir,"browser-relay-local-binding.mjs","8DF92965621F067FECF5EB92A556C66ECB1C6A2C6E015746286130D2C0917A15");
  Pin(dir,"agent-release-v1/agent-core.mjs","1BB702AFE362F3B460FD8DA264274E1BBB85087A1E96E968117AE8364F0B870E");
  // Historical Session 0 route, not a supported current-user deployment.
  Pin(dir,"agent-release-v1/browser-approved-agent-relay.mjs","4D63BB60D1D4985A8375A5D9FD88EEC1F6654C158FCD0287B27D7FE918A6EB74");
 }
 static void VerifyRelease(string dir){
  string exe=Path.Combine(dir,"BrowserCompanion.V1.exe");
  if(Sha(exe)!=CompanionHash)throw new Exception("COMPANION_HASH_DENIED");
  VerifySigned(Process.GetCurrentProcess().MainModule.FileName);VerifySigned(exe);
 }
 void Provision(string dir){
  string file=Path.Combine(dir,"BYL-Internal-DC-Code-Signing-V1.cer");
  if(Sha(file)!=CertHash)throw new Exception("CERT_HASH_DENIED");
  bool added=false;
  using(var cert=new X509Certificate2(file))using(var store=new X509Store(StoreName.Root,StoreLocation.CurrentUser)){
   if(cert.Thumbprint!=Thumb||cert.HasPrivateKey)throw new Exception("CERT_DENIED");
   store.Open(OpenFlags.ReadWrite);
   try{
    if(store.Certificates.Find(X509FindType.FindByThumbprint,Thumb,false).Count==0){store.Add(cert);added=true;}
    VerifyRelease(dir);
    File.WriteAllText(Path.Combine(dir,"service-state","signature-verification.txt"),"SERVICE_CONTEXT_AUTHENTICODE_VALID; CURRENT_USER_ONLY");
   }catch{if(added)store.Remove(cert);throw;}
  }
  ThreadPool.QueueUserWorkItem(_=>{try{Stop();}catch{}});
 }
 protected override void OnStart(string[] args){
  Identity(); string dir=AppDomain.CurrentDomain.BaseDirectory;
  if(args.Length==1&&args[0]=="provision-internal-signer"){Provision(dir);return;}
  if(args.Length!=0)throw new Exception("SERVICE_ARGS_DENIED");
  VerifyRelease(dir);
  string node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe");
  string entry=Path.Combine(dir,"browser-relay-service-entry.mjs");
  if(!File.Exists(node)||!File.Exists(entry))throw new Exception("FIXED_ENTRY_MISSING");
  VerifyStartup(dir,node);
  var lim=new Extended();lim.BasicLimitInformation.LimitFlags=KILL_ON_JOB_CLOSE;
  job=CreateJobObject(IntPtr.Zero,null);
  if(job==IntPtr.Zero||!SetInformationJobObject(job,9,ref lim,(uint)Marshal.SizeOf(typeof(Extended)))){Cleanup();throw new Exception("JOB_CONFIG_DENIED");}
  try {
   var psi=new ProcessStartInfo(node,"\""+entry+"\""){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=dir,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
   child=new Process{StartInfo=psi,EnableRaisingEvents=true};
   psi.EnvironmentVariables.Remove("NODE_OPTIONS");psi.EnvironmentVariables.Remove("NODE_PATH");
   child.OutputDataReceived+=(s,e)=>{if(e.Data=="FIXED_BROWSER_RELAY_STARTED"){started=true;ready.Set();}};child.ErrorDataReceived+=(s,e)=>{};
   child.Exited+=(s,e)=>{ready.Set();if(!stopping)ThreadPool.QueueUserWorkItem(_=>{try{Stop();}catch{}});};
   if(!child.Start())throw new Exception("START_DENIED");
   // Entry is inert until the fixed token below; no listener before job ownership.
   if(!AssignProcessToJobObject(job,child.Handle))throw new Exception("JOB_ASSIGN_DENIED");
   child.BeginOutputReadLine();child.BeginErrorReadLine();
   child.StandardInput.WriteLine("BYL_BROWSER_RELAY_START");child.StandardInput.Close();
   if(!ready.Wait(12000)||!started||child.HasExited)throw new Exception("RELAY_LISTENER_NOT_READY");
  }catch{Cleanup();throw;}
 }
 void Cleanup(){
  stopping=true;
  if(child!=null){try{if(!child.HasExited)child.Kill();}catch{}}
  if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}
  if(child!=null){try{child.WaitForExit(5000);}catch{}child.Dispose();child=null;}
 }
 protected override void OnStop(){Cleanup();}
 static int Main(string[] args){try{if(args.Length!=0)return 3;Identity();ServiceBase.Run(new BrowserRelayService());return 0;}catch{return 1;}}
}
